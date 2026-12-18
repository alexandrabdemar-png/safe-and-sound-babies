-- RLS and search tests for public.product_directory and the
-- public.product_search_index view (drizzle migration 0015).
\set ON_ERROR_STOP on

-- ── Seed data is present and readable by signed-in users ──────────────────
SELECT test.login('authenticated', '11111111-1111-1111-1111-111111111111');
SELECT test.assert(
  (SELECT count(*) FROM public.product_directory) >= 200,
  'the lesser-known product seed is readable by a signed-in user'
);
SELECT test.assert(
  (SELECT count(*) FROM public.product_search_index
     WHERE name ILIKE '%jool%nova%' AND barcode IS NULL) >= 1,
  'a directory product is found by name through the search view, with no barcode'
);
SELECT test.assert(
  (SELECT count(*) FROM public.product_search_index WHERE brand ILIKE '%Kolcraft%') >= 3,
  'brand search through the view reaches directory rows'
);
SELECT test.logout();

-- ── Catalog rows still come through the view with their barcode ───────────
SELECT test.login('service_role');
INSERT INTO public.product_catalog (barcode, name, brand, category, is_baby_product, source)
VALUES ('036000291452', 'Test Stroller', 'Test Brand', 'formula', true, 'openfoodfacts');
SELECT test.logout();
SELECT test.login('authenticated', '22222222-2222-2222-2222-222222222222');
SELECT test.assert(
  (SELECT count(*) FROM public.product_search_index WHERE barcode = '036000291452') = 1,
  'catalog rows keep their barcode in the search view'
);

-- ── Adversarial: signed-in users cannot write to the directory ────────────
SELECT test.assert_raises(
  $$INSERT INTO public.product_directory (name, brand, category) VALUES ('Fake', 'Fake', 'toys')$$,
  'authenticated users cannot add directory rows'
);
SELECT test.assert_raises(
  $$UPDATE public.product_directory SET name = 'Tampered' WHERE brand = 'Kolcraft'$$,
  'authenticated users cannot edit directory rows'
);
SELECT test.logout();

-- ── Adversarial: anon reads nothing ───────────────────────────────────────
SELECT test.login('anon');
SELECT test.assert_raises(
  $$SELECT * FROM public.product_directory$$,
  'anon cannot read the directory'
);
SELECT test.assert_raises(
  $$SELECT * FROM public.product_search_index$$,
  'anon cannot read the search view'
);
SELECT test.logout();
