DROP POLICY IF EXISTS language_read ON public.languages;
REVOKE SELECT ON public.languages FROM anon;
CREATE POLICY language_admin_read ON public.languages FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));