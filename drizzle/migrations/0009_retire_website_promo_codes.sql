REVOKE EXECUTE ON FUNCTION public.redeem_promo_code(text) FROM authenticated;
UPDATE public.promo_codes SET active = false WHERE code = 'POMFAMILY3';
COMMENT ON TABLE public.promo_codes IS 'DEPRECATED: unused. Free Pro codes are Apple offer codes created in App Store Connect.';
COMMENT ON TABLE public.promo_redemptions IS 'DEPRECATED: unused. Free Pro codes are Apple offer codes created in App Store Connect.';
COMMENT ON FUNCTION public.redeem_promo_code(text) IS 'DEPRECATED: unused. Free Pro codes are Apple offer codes created in App Store Connect.';