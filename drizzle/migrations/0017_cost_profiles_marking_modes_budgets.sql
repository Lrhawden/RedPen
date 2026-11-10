ALTER TABLE public.profiles
  ADD COLUMN default_model_profile text NOT NULL DEFAULT 'economy',
  ADD COLUMN monthly_credit_limit numeric;
ALTER TABLE public.assessments
  ADD COLUMN model_profile text NOT NULL DEFAULT 'economy';
ALTER TABLE public.scripts
  ADD COLUMN model_profile text,
  ADD COLUMN marking_mode text;

ALTER TABLE public.profiles DROP CONSTRAINT profiles_default_passes_check;
ALTER TABLE public.assessments DROP CONSTRAINT assessments_passes_check;

UPDATE public.assessments SET model_profile = 'premium';
UPDATE public.scripts s
SET model_profile = a.model_profile, marking_mode = a.passes
FROM public.assessments a
WHERE a.id = s.assessment_id;
UPDATE public.profiles SET default_passes = 'standard';

ALTER TABLE public.scripts
  ALTER COLUMN model_profile SET DEFAULT 'economy',
  ALTER COLUMN model_profile SET NOT NULL,
  ALTER COLUMN marking_mode SET DEFAULT 'standard',
  ALTER COLUMN marking_mode SET NOT NULL;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_default_passes_check CHECK (default_passes IN ('standard', 'thorough', 'quick')),
  ADD CONSTRAINT profiles_default_model_profile_check CHECK (default_model_profile IN ('economy', 'premium')),
  ADD CONSTRAINT profiles_monthly_credit_limit_check CHECK (monthly_credit_limit IS NULL OR monthly_credit_limit > 0);
ALTER TABLE public.assessments
  ADD CONSTRAINT assessments_passes_check CHECK (passes IN ('standard', 'thorough', 'quick')),
  ADD CONSTRAINT assessments_model_profile_check CHECK (model_profile IN ('economy', 'premium'));
ALTER TABLE public.scripts
  ADD CONSTRAINT scripts_model_profile_check CHECK (model_profile IN ('economy', 'premium')),
  ADD CONSTRAINT scripts_marking_mode_check CHECK (marking_mode IN ('standard', 'thorough', 'quick'));