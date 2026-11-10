ALTER TABLE public.scripts ADD COLUMN run_started_at timestamp with time zone;
UPDATE public.scripts SET run_started_at = created_at;
ALTER TABLE public.scripts ALTER COLUMN run_started_at SET DEFAULT now(), ALTER COLUMN run_started_at SET NOT NULL;

CREATE OR REPLACE FUNCTION public.teacher_month_credits(p_teacher uuid, p_month timestamp with time zone)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT coalesce(sum(cost_credits), 0)::numeric
  FROM public.ai_calls
  WHERE teacher_id = p_teacher AND created_at >= date_trunc('month', p_month);
$$;
REVOKE ALL ON FUNCTION public.teacher_month_credits(uuid, timestamp with time zone) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.teacher_month_credits(uuid, timestamp with time zone) TO service_role;