CREATE TABLE public.admin_enrollment (id boolean PRIMARY KEY DEFAULT true, email text NOT NULL, CHECK(id));
GRANT ALL ON public.admin_enrollment TO service_role;
ALTER TABLE public.admin_enrollment ENABLE ROW LEVEL SECURITY;
INSERT INTO public.admin_enrollment(id,email) VALUES(true,'rojh_85@hotmail.com');