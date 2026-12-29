CREATE OR REPLACE FUNCTION public.record_feature_tests(p_run_id uuid, p_status text, p_checks jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('pass','warn','fail') OR p_checks IS NULL OR jsonb_typeof(p_checks) <> 'array' OR length(p_checks::text) > 1000000 THEN RAISE EXCEPTION 'Invalid test result'; END IF;
  INSERT INTO public.recall_health_checks(id,status,trigger,checks) VALUES(p_run_id,p_status,'feature_test',p_checks) ON CONFLICT(id) DO NOTHING;
  RETURN p_run_id;
END;
$$;
REVOKE ALL ON FUNCTION public.record_feature_tests(uuid,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_feature_tests(uuid,text,jsonb) TO authenticated;