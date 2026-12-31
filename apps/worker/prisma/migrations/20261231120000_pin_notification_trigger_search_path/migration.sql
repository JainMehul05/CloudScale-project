-- Pin search_path on the notification trigger function to pg_catalog, its own schema,
-- and pg_temp last so callers cannot break or shadow table or built-in lookups.
DO $$
DECLARE
  target_schema text;
BEGIN
  SELECT n.nspname INTO target_schema
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.proname = 'cloudscale_enqueue_deployment_notice'
    AND p.pronargs = 0
    AND n.nspname = current_schema()
  LIMIT 1;
  IF target_schema IS NULL THEN
    RAISE EXCEPTION 'cloudscale_enqueue_deployment_notice() not found in schema %', current_schema();
  END IF;
  EXECUTE format(
    'ALTER FUNCTION %I.cloudscale_enqueue_deployment_notice() SET search_path = pg_catalog, %I, pg_temp',
    target_schema,
    target_schema
  );
END;
$$;
