# Hosted app

This folder contains the hosted build. The original Version 2 demo remains unchanged beside it.

## Agreed scope

- Public pages for approved Directorate information, leadership profiles and departments.
- Private staff sign-in for the Director, Deputy Directors, Secretary, Vice Secretaries and Directorate members.
- Directorate coordination is the primary focus: officer oversight, task assignments, reports, meetings and documents. Support-group registration and verification remain a secondary staff-managed records module with a short intake form; representatives do not sign in or self-register.
- Shared officer, task, report, meeting and document records, with assigned and department access rules.
- Responsive use on phones and computers.

## Stack

Supabase provides staff authentication, Postgres and private document storage. Vercel serves the website. Database access is restricted with Row Level Security. The browser uses only the Supabase publishable key in `config.js`; never put a service-role/secret key in browser files.

## Existing project setup

The connected Supabase project contains the core application tables, Row Level Security policies and private `official-documents` storage bucket. Apply any new SQL migration in `supabase/` before deploying code that depends on it. The local `config.js` points to that project using its publishable key. Public sign-up should remain disabled.

### Support-group locations and coverage

Apply `supabase/group_locations_and_coverage_migration.sql` once in the Supabase SQL Editor before using the updated registration form. It adds `support_group_locations` for office, meeting and branch addresses, plus `support_group_coverage` for statewide or selected-LGA coverage. Existing LGA, ward and location notes are copied into a primary location row; existing coverage is left blank for staff to confirm rather than inferred.

### Public coverage dashboard and Strength Index

Apply `supabase/public_strength_index_migration.sql` after the locations and coverage migration. The public page reads only aggregate totals and approved index entries through restricted RPC functions. A group must opt in during registration, be verified, and be approved by the Director before its name and LGA coverage score appear publicly. Coverage changes remove the entry from the index until the Director approves it again. Representative details, contacts, addresses and staff records are never returned by the public functions.

New staff profiles start inactive. Invite staff through Supabase Auth, then set the correct `role`, `department_id` and `is_active = true` on their profile. The records department name must remain `Support Group Records and Administration` for its group-registry access rule.

## Deployment

Deploy the `hosted_app` folder as a static Vercel project. Vercel can create a deployment by uploading a project folder; it will receive a temporary `vercel.app` address until a custom domain is added. See [Vercel's deployment guide](https://vercel.com/docs/projects/deploy-from-cli) for deployment options.

Before public launch, add approved leadership names, biographies and photographs, confirm department mandates, and add authorised public contact details. Do not add the Supabase secret key to the project.

## Current state

The frontend is wired to Supabase for sign-in, password reset, dashboard summaries, officer and department directories, support-group registration, addresses and service coverage, review, tasks, reports, meetings and private document upload. Staff invitations and role assignment are managed in Supabase at this stage. The earlier Version 2 `index.html` remains a browser-only demo and must not be used for live records.



### Principal officer profiles

The Director can add, edit, publish, unpublish, reorder and remove principal officer cards from the private Leadership page. Before enabling portrait uploads, apply supabase/leadership_media_migration.sql once in the Supabase SQL Editor. The migration creates a public read-only portrait bucket and limits profile management and uploads to active Director accounts. Officer profiles appear on the public home page only when published. Use JPG, PNG or WebP images up to 5 MB.

