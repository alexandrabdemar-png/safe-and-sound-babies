CREATE OR REPLACE FUNCTION public.barcode_check_digit_ok(digits text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  n int := length(digits);
  s int := 0;
  i int;
  w int := 3;
BEGIN
  IF digits IS NULL OR n < 2 OR digits !~ '^[0-9]+$' THEN RETURN false; END IF;
  FOR i IN REVERSE (n - 1)..1 LOOP
    s := s + substr(digits, i, 1)::int * w;
    w := CASE WHEN w = 3 THEN 1 ELSE 3 END;
  END LOOP;
  RETURN ((10 - (s % 10)) % 10) = substr(digits, n, 1)::int;
END $$;

-- Must stay identical to normalizeBarcode in supabase/functions/_shared/normalizeBarcode.ts
CREATE OR REPLACE FUNCTION public.normalize_barcode(code text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  d text;
  ns text;
  m text;
  last text;
  a text;
BEGIN
  IF code IS NULL THEN RETURN NULL; END IF;
  d := regexp_replace(code, '[^0-9]', '', 'g');
  IF length(d) = 8 AND substr(d, 1, 1) IN ('0', '1') THEN
    ns := substr(d, 1, 1);
    m := substr(d, 2, 6);
    last := substr(m, 6, 1);
    a := CASE
      WHEN last IN ('0', '1', '2') THEN ns || substr(m, 1, 2) || last || '0000' || substr(m, 3, 3)
      WHEN last = '3' THEN ns || substr(m, 1, 3) || '00000' || substr(m, 4, 2)
      WHEN last = '4' THEN ns || substr(m, 1, 4) || '00000' || substr(m, 5, 1)
      ELSE ns || substr(m, 1, 5) || '0000' || last
    END || substr(d, 8, 1);
    IF public.barcode_check_digit_ok(a) AND (ns = '0' OR NOT public.barcode_check_digit_ok(d)) THEN
      d := a;
    END IF;
  END IF;
  RETURN ltrim(d, '0');
END $$;

ALTER TABLE public.product_catalog
  ADD COLUMN barcode_normalized text GENERATED ALWAYS AS (public.normalize_barcode(barcode)) STORED;
CREATE INDEX idx_product_catalog_barcode_normalized ON public.product_catalog (barcode_normalized);

CREATE TABLE public.recalled_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  barcode text NOT NULL,
  barcode_normalized text GENERATED ALWAYS AS (public.normalize_barcode(barcode)) STORED,
  name text,
  brand text,
  category text,
  is_baby_product boolean NOT NULL DEFAULT true,
  image_url text,
  source text NOT NULL,
  raw jsonb,
  safety_note text NOT NULL,
  -- Every entry must point at a verified official notice: a spreadsheet
  -- annotation alone never makes a product "recalled".
  recall_id uuid NOT NULL REFERENCES public.recalls(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (barcode, recall_id)
);
CREATE INDEX idx_recalled_products_barcode_normalized ON public.recalled_products (barcode_normalized);
CREATE INDEX idx_recalled_products_recall_id ON public.recalled_products (recall_id);

GRANT SELECT ON public.recalled_products TO authenticated;
GRANT ALL ON public.recalled_products TO service_role;
ALTER TABLE public.recalled_products ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users can read recalled products"
  ON public.recalled_products FOR SELECT TO authenticated USING (true);

INSERT INTO public.recalled_products (barcode, name, brand, category, is_baby_product, image_url, source, raw, safety_note, recall_id)
SELECT pc.barcode, pc.name, pc.brand, pc.category, pc.is_baby_product, pc.image_url, pc.source, pc.raw,
  'Some of these carriers were recalled in 2020 because the buckles can break (fall hazard). Only lot codes 2018 0619 and 2018 0719 are affected — check the label inside the carrier. If yours matches, stop using it and contact Infantino for a free replacement.',
  r.id
FROM public.product_catalog pc
JOIN public.recalls r ON r.source = 'cpsc' AND r.source_id = '20-071' AND r.official
WHERE pc.barcode = '773554002027';

INSERT INTO public.recalled_products (barcode, name, brand, category, is_baby_product, image_url, source, raw, safety_note, recall_id)
SELECT pc.barcode, pc.name, pc.brand, pc.category, pc.is_baby_product, pc.image_url, pc.source, pc.raw,
  'Clek Foonf and Fllo seats made from December 3, 2012 to May 20, 2021 were recalled (NHTSA 21C-005): a child can pick foam off through the buckle opening, a choking hazard. Check the date label on your seat. If it is in that range, ask Clek for the free insert — the official notice allows continued use while you wait.',
  r.id
FROM public.product_catalog pc
JOIN public.recalls r ON r.source = 'nhtsa' AND r.source_id = '21C005' AND r.official
WHERE pc.barcode IN ('826783014016', '826783012920');