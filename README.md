# Support Group Coordination Directorate System

Staff-only Directorate management portal for officer coordination, tasks, reports, meetings, support-group registration, analytics, certificates, and public leadership information.

## Deploy

Deploy this repository as a static site on Vercel. The app uses `config.js` for the Supabase project URL and publishable key. Never place a Supabase secret/service-role key in browser code.

## Supabase

- Apply `supabase/schema.sql` to create the database schema and access policies if this project has not already been configured.
- Apply `supabase/leadership_media_migration.sql` to enable public leadership portraits with Director-only management.
- Create staff accounts through Supabase Authentication and activate their profiles with the correct role and department.

The app is a static HTML/CSS/JavaScript site and does not require a build step.
