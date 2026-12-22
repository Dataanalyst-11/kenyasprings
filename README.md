# Kenya Springs Production Monitor

Static HTML/CSS/JavaScript app using Firebase Authentication and Cloud Firestore.

## Included
- Sign-in screen
- Dashboard and Daily Tasker
- Confirmed hourly production entries with Standard, Expressway Orders and Customized orders categories; explicit zero entry required per SKU
- Hourly matrix viewing can be granted separately from hourly entry permission
- Daily Tasker and hourly matrix Today / Custom date filters
- End-of-day category summaries with SKU-level totals
- Expressway Lounge case targets can be edited by users with edit-target permission
- SKU-specific units: 10LTR and 20LTR in Pieces; the other four SKUs in Bales
- Daily standard plan entry
- Custom demand-based production
- CSV summary export
- Admin user creation and granular permission checkboxes
- Firestore security rules starter

## Firebase setup
1. Create a Firebase project and register a Web App.
2. Enable Authentication > Email/Password.
3. Create a Cloud Firestore database.
4. Copy your Web App config into `firebase.js`.
5. Deploy `firestore.rules` in Firestore > Rules.
6. Create the first Admin account in Firebase Authentication > Users.
7. In Firestore, create `users/{ADMIN_UID}` with:
   ```json
   {
     "name": "System Administrator",
     "email": "admin@example.com",
     "role": "Admin",
     "permissions": {
       "view_dashboard": true,
       "view_schedule": true,
       "edit_schedule": true,
       "create_batches": true,
       "edit_targets": true,
       "record_hourly": true,
       "view_hourly": true,
       "edit_production": true,
       "create_custom": true,
       "view_reports": true,
       "export_reports": true,
       "manage_users": true
     }
   }
   ```
8. Upload the files to your GitHub repository and enable GitHub Pages.

## Important notes before live operational use
- This is a functional starter implementation, not yet a fully hardened production release.
- The Admin user creation form uses Firebase client-side account creation; creating another account changes the current browser's Firebase Auth session. Create users through Firebase Console or a trusted Cloud Function for production use. The in-app flow is therefore best treated as a prototype and should be replaced before operational rollout.
- Firestore rules should be tested in the Firebase Rules Playground. For stricter security, use Cloud Functions for user provisioning and prevent users from changing their own role/permissions.
- Monthly Gantt calendar, plan editing UI, shift configuration, audit history, and cross-date/monthly reporting are not yet implemented in this first build. The underlying records are date-based, and the next iteration should add those screens and controls.
- Do not put service-account keys or private credentials in this repository.
