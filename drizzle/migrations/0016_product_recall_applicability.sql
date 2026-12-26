ALTER TABLE public.product_recalls ADD COLUMN not_applicable boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.keep_recall_applicability() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$ BEGIN IF NEW.not_applicable THEN NEW.acknowledged := true; END IF; RETURN NEW; END $$;
CREATE TRIGGER keep_recall_applicability BEFORE INSERT OR UPDATE ON public.product_recalls FOR EACH ROW EXECUTE FUNCTION public.keep_recall_applicability();
CREATE FUNCTION public.keep_product_recall_applicability() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$ BEGIN IF NEW.recalled AND EXISTS (SELECT 1 FROM public.product_recalls WHERE product_id = NEW.id AND not_applicable) AND NOT EXISTS (SELECT 1 FROM public.product_recalls WHERE product_id = NEW.id AND NOT not_applicable) THEN NEW.recalled := false; END IF; RETURN NEW; END $$;
CREATE TRIGGER keep_product_recall_applicability BEFORE UPDATE OF recalled ON public.products FOR EACH ROW EXECUTE FUNCTION public.keep_product_recall_applicability();
CREATE FUNCTION public.set_product_recall_applicability(p_product_id uuid, p_source text, p_source_id text, p_not_applicable boolean) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$ DECLARE n integer; BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
PERFORM id FROM public.products WHERE id = p_product_id AND (user_id = auth.uid() OR public.has_product_access(id, 'editor')) FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'Product not found or editing not allowed'; END IF;
UPDATE public.product_recalls pr SET not_applicable = p_not_applicable, acknowledged = p_not_applicable FROM public.recalls r WHERE pr.product_id = p_product_id AND pr.recall_id = r.id AND r.source = p_source AND r.source_id = p_source_id;
GET DIAGNOSTICS n = ROW_COUNT;
IF n = 0 THEN RAISE EXCEPTION 'Recall match not found. Please reopen the product and try again.'; END IF;
UPDATE public.products SET recalled = EXISTS (SELECT 1 FROM public.product_recalls WHERE product_id = p_product_id AND NOT not_applicable) WHERE id = p_product_id;
END $$;
REVOKE ALL ON FUNCTION public.set_product_recall_applicability(uuid,text,text,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_product_recall_applicability(uuid,text,text,boolean) TO authenticated;