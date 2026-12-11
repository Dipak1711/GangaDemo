# Department B: tables, functions and migrations

Naming: migrations `p1_b_NN_*.sql` (Person 1, Department B). Run files `supabase/run_p1_b_NN.sql` wrap each in a transaction. All live except where noted.

| Migration | Adds | Reuses |
|---|---|---|
| p1_b_01 sales foundation | permissions crm.*, sales.dashboard.read; six verticals as sub-departments B1–B6 (trigger for new companies); lists customerTypes, leadSources, lostReasons, contactMethods; customer party type, contact WhatsApp/primary | customers, customer_contacts, addresses, departments, dropdown_items |
| p1_b_02 customer accounts | customer_accounts (customer to company and vertical, owner); crm_find_similar_customers | customers |
| p1_b_03 leads, enquiries | leads, enquiries, crm_item_lines, crm_activities (follow-ups and history); crm_set_status, crm_lead_convert | items, units, customers |
| p1_b_04 quotations | sales_quotations, sales_quotation_lines, sales_quotation_line_costs (margin permission); crm_quote_submit/decide/set_status/revise/totals; sales_discount_limit setting; private.approvers | items, units, currencies, app_settings |
| p1_b_05 sales orders | sales_orders, sales_order_lines; crm_order_from_quote/confirm/decide/amend/set_status/totals | quotations, enquiries |
| p1_b_06 channels | sales_territories, dealer_profiles, tenders, tender_requirements; crm_dealer_set_status, crm_tender_set_status/decide; lists dealerCategories, tenderTypes; documents entity types dealer, tender, order (allowed list widened) | documents, customers, countries, states |
| p1_b_07 marketing, service | marketing_campaigns (campaign or exhibition), service_cases (complaint, service request, return, replacement, feedback); leads.campaign_id; crm_case_set_status, crm_case_feedback; documents entity types campaign, case | documents, leads, sales_orders |
| p1_b_08 targets, reports | crm_sales_summary (one summary by vertical and person); sales_sync_targets feeds Department A targets; four mgmt_data_sources marked connected | mgmt_goals, mgmt_targets, mgmt_target_updates, mgmt_data_sources |

Not duplicated: customers (shared; link rows only), departments (verticals), documents (agreements, tender papers, campaign materials, case evidence), goals and targets (Department A), tasks and notifications.

Hand-offs for other departments, read points only (no copies): customers and their accounts; sales_orders and lines (Finance, Stores, Production); tenders.department_ref and service_cases.warranty_ref (Department J); dealer_profiles.credit_limit and discount_percent.
