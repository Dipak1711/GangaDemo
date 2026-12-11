-- Department C (Engineering, Design & Production), slice C0: permissions, roles and Access control pages.
-- Reserved migration range for Department C: 90 to 119. Needs files 01 to 88. Safe to run more than once.
-- New pages are Hidden for every role except those granted below (and the Administrator).

insert into public.permissions (key, description) values
  ('eng.read', 'View products, specifications and drawings'),
  ('eng.manage', 'Draft and edit specifications and drawings'),
  ('eng.approve', 'Approve or reject specifications and drawing revisions'),
  ('bom.read', 'View bills of materials'),
  ('bom.manage', 'Draft and edit bills of materials'),
  ('bom.approve', 'Approve or reject bills of materials'),
  ('prod.read', 'View production plans, orders and job cards'),
  ('prod.manage', 'Plan and manage production orders'),
  ('prod.shopfloor', 'Update job cards, issue material and receive finished goods'),
  ('quality.read', 'View inspections and rejections'),
  ('quality.manage', 'Record inspections, rejections and corrective actions'),
  ('costing.read', 'View production rates and costs (confidential)'),
  ('costing.manage', 'Enter production rates and close orders with costing')
on conflict (key) do nothing;

-- Three roles for the people who do this work.
insert into public.roles (name, description)
select v.name, v.description from (values
  ('Production Manager', 'Plans and runs production; sees costs'),
  ('Design Engineer', 'Prepares specifications, drawings and bills of materials'),
  ('QC Inspector', 'Records inspections and rejections')
) as v (name, description)
where not exists (select 1 from public.roles r where r.name = v.name);

-- Who holds what. Roles not listed (Sales Manager, Accountant, Store Keeper) see nothing until the Access control screen changes it.
insert into public.role_permissions (role_id, permission_key, scope)
select r.id, g.key, 'company'::public.access_scope
from public.roles r
join (values
  ('Administrator', 'eng.read'), ('Administrator', 'eng.manage'), ('Administrator', 'eng.approve'),
  ('Administrator', 'bom.read'), ('Administrator', 'bom.manage'), ('Administrator', 'bom.approve'),
  ('Administrator', 'prod.read'), ('Administrator', 'prod.manage'), ('Administrator', 'prod.shopfloor'),
  ('Administrator', 'quality.read'), ('Administrator', 'quality.manage'),
  ('Administrator', 'costing.read'), ('Administrator', 'costing.manage'),
  ('Director', 'eng.read'), ('Director', 'eng.approve'), ('Director', 'bom.read'), ('Director', 'bom.approve'),
  ('Director', 'prod.read'), ('Director', 'quality.read'), ('Director', 'costing.read'),
  ('Production Manager', 'eng.read'), ('Production Manager', 'eng.approve'), ('Production Manager', 'bom.read'), ('Production Manager', 'bom.approve'),
  ('Production Manager', 'prod.read'), ('Production Manager', 'prod.manage'), ('Production Manager', 'prod.shopfloor'),
  ('Production Manager', 'quality.read'), ('Production Manager', 'costing.read'), ('Production Manager', 'costing.manage'),
  ('Design Engineer', 'eng.read'), ('Design Engineer', 'eng.manage'), ('Design Engineer', 'bom.read'), ('Design Engineer', 'bom.manage'),
  ('Design Engineer', 'prod.read'),
  ('QC Inspector', 'eng.read'), ('QC Inspector', 'bom.read'), ('QC Inspector', 'prod.read'),
  ('QC Inspector', 'quality.read'), ('QC Inspector', 'quality.manage'),
  -- What the screens need from shared data: product, unit and category lists, and the drawing documents.
  ('Production Manager', 'items.read'), ('Production Manager', 'units.read'), ('Production Manager', 'categories.read'),
  ('Design Engineer', 'items.read'), ('Design Engineer', 'items.manage'), ('Design Engineer', 'units.read'), ('Design Engineer', 'categories.read'),
  ('QC Inspector', 'items.read'), ('QC Inspector', 'units.read'),
  ('Director', 'items.read'),
  ('Design Engineer', 'document.read'), ('Design Engineer', 'document.upload'), ('Design Engineer', 'document.confidential'),
  ('Production Manager', 'document.read'), ('Production Manager', 'document.confidential'),
  ('QC Inspector', 'document.read'), ('QC Inspector', 'document.confidential'),
  ('Director', 'document.read'), ('Director', 'document.confidential')
) as g (role_name, key) on g.role_name = r.name
on conflict (role_id, permission_key) do nothing;

-- The pages of the Access control grid. A page's Read level needs its read permission; Write adds the rest.
insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('eng-products', 'Production', 'Product management', 120, 'eng.read'),
  ('eng-specs', 'Production', 'Product specifications', 121, 'eng.read'),
  ('eng-drawings', 'Production', 'Drawings', 122, 'eng.read'),
  ('eng-approval', 'Production', 'Drawing and specification approval', 123, null),
  ('bom', 'Production', 'BOM management', 124, 'bom.read'),
  ('bom-revisions', 'Production', 'BOM approval', 125, null),
  ('prod-schedule', 'Production', 'Production schedule', 126, 'prod.read'),
  ('prod-orders', 'Production', 'Production orders', 127, 'prod.read'),
  ('job-cards', 'Production', 'Job cards', 128, 'prod.read'),
  ('material-issue', 'Production', 'Material consumption', 129, 'prod.read'),
  ('wip', 'Production', 'Work-in-progress', 130, 'prod.read'),
  ('quality', 'Production', 'Inspections', 131, 'quality.read'),
  ('rework', 'Production', 'Rejections and rework', 132, 'quality.read'),
  ('finished-goods', 'Production', 'Production completion', 133, 'prod.read'),
  ('costing', 'Production', 'Cost summaries', 134, 'costing.read')
on conflict (key) do nothing;

insert into public.page_permissions (page_key, permission_key) values
  ('eng-products', 'eng.read'), ('eng-products', 'eng.manage'),
  ('eng-specs', 'eng.read'), ('eng-specs', 'eng.manage'),
  ('eng-drawings', 'eng.read'), ('eng-drawings', 'eng.manage'),
  ('eng-approval', 'eng.approve'),
  ('bom', 'bom.read'), ('bom', 'bom.manage'),
  ('bom-revisions', 'bom.approve'),
  ('prod-schedule', 'prod.read'), ('prod-schedule', 'prod.manage'),
  ('prod-orders', 'prod.read'), ('prod-orders', 'prod.manage'),
  ('job-cards', 'prod.read'), ('job-cards', 'prod.shopfloor'),
  ('material-issue', 'prod.read'), ('material-issue', 'prod.shopfloor'),
  ('wip', 'prod.read'),
  ('quality', 'quality.read'), ('quality', 'quality.manage'),
  ('rework', 'quality.read'), ('rework', 'quality.manage'),
  ('finished-goods', 'prod.read'), ('finished-goods', 'prod.shopfloor'),
  ('costing', 'costing.read'), ('costing', 'costing.manage')
on conflict do nothing;
