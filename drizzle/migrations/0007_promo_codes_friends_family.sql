CREATE TABLE public.promo_codes (
  code text PRIMARY KEY CHECK (code = upper(code)),
  free_months integer NOT NULL CHECK (free_months > 0),
  max_redemptions integer NOT NULL CHECK (max_redemptions > 0),
  redeemed_count integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT promo_codes_within_limit CHECK (redeemed_count >= 0 AND redeemed_count <= max_redemptions)
);
GRANT ALL ON public.promo_codes TO service_role;
ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "No direct access to promo codes" ON public.promo_codes FOR ALL TO authenticated USING (false) WITH CHECK (false);

CREATE TABLE public.promo_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL REFERENCES public.promo_codes(code),
  user_id uuid NOT NULL,
  redeemed_at timestamptz NOT NULL DEFAULT now(),
  pro_until timestamptz NOT NULL,
  UNIQUE (code, user_id)
);
CREATE INDEX promo_redemptions_user_id_idx ON public.promo_redemptions (user_id);
GRANT SELECT ON public.promo_redemptions TO authenticated;
GRANT ALL ON public.promo_redemptions TO service_role;
ALTER TABLE public.promo_redemptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users view own promo redemptions" ON public.promo_redemptions FOR SELECT TO authenticated USING (auth.uid() = user_id);

ALTER TABLE public.subscriptions DROP CONSTRAINT subscriptions_payment_provider_check;
ALTER TABLE public.subscriptions ADD CONSTRAINT subscriptions_payment_provider_check
  CHECK (payment_provider = ANY (ARRAY['stripe'::text, 'apple'::text, 'promo'::text]));

CREATE FUNCTION public.redeem_promo_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_code public.promo_codes%ROWTYPE;
  v_until timestamptz;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  END IF;

  SELECT * INTO v_code FROM public.promo_codes
   WHERE code = upper(btrim(coalesce(p_code, ''))) FOR UPDATE;
  IF NOT FOUND OR NOT v_code.active THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid');
  END IF;

  IF EXISTS (SELECT 1 FROM public.promo_redemptions r WHERE r.code = v_code.code AND r.user_id = v_user) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_redeemed');
  END IF;

  IF v_code.redeemed_count >= v_code.max_redemptions THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'used_up');
  END IF;

  v_until := now() + make_interval(months => v_code.free_months);

  INSERT INTO public.promo_redemptions (code, user_id, pro_until) VALUES (v_code.code, v_user, v_until);
  UPDATE public.promo_codes SET redeemed_count = redeemed_count + 1 WHERE code = v_code.code;
  INSERT INTO public.subscriptions
    (user_id, plan, status, payment_provider, environment, product_id,
     current_period_start, current_period_end, cancel_at_period_end)
  VALUES
    (v_user, 'pro', 'active', 'promo', 'live', 'promo:' || v_code.code, now(), v_until, true);

  RETURN jsonb_build_object('ok', true, 'pro_until', v_until);
END;
$$;
REVOKE ALL ON FUNCTION public.redeem_promo_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_promo_code(text) TO authenticated, service_role;

INSERT INTO public.promo_codes (code, free_months, max_redemptions) VALUES ('POMFAMILY3', 3, 22);