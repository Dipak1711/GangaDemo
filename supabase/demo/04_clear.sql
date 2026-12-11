-- Removes demo/04_workflows_documents.sql data.
do $c$
begin
  delete from public.document_versions where document_id in (select id from public.documents where title like '%[Demo]');
  delete from public.document_access_events where document_id in (select id from public.documents where title like '%[Demo]');
  delete from public.documents where title like '%[Demo]';
  delete from public.approval_actions where instance_id in (select id from public.workflow_instances where title like '%[Demo]');
  delete from public.workflow_instance_steps where instance_id in (select id from public.workflow_instances where title like '%[Demo]');
  delete from public.workflow_instances where title like '%[Demo]';
  delete from public.workflow_steps where workflow_id in (select id from public.workflows where name like '%[Demo]');
  delete from public.workflows where name like '%[Demo]';
end
$c$;
