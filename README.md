# DEZELIO — GLOBAL CREATIVE STUDIO

A responsive portfolio and admin platform for DEZELIO, built with Node.js, Express, Handlebars, MongoDB, and Cloudinary. Portfolio content is database-driven: changes made in the admin area are visible on the public site immediately, with no rebuild or redeploy.

## Requirements

- Node.js 20.19 or newer
- MongoDB Atlas database and connection string
- Cloudinary account (for persistent portfolio images)

## Run locally

1. Copy `.env.example` to `.env`.
2. Set `MONGODB_URI`, a long random `SESSION_SECRET`, the public `SITE_URL`, all three Cloudinary credentials, and the initial `ADMIN_USERNAME`, `ADMIN_EMAIL`, and strong `ADMIN_PASSWORD`.
3. Install and start:

   ```sh
   npm install
   npm run dev
   ```

4. Visit `http://localhost:3000`. Public pages are `/`, `/about`, `/services`, `/portfolio`, `/work/:id`, and `/contact`. Admin sign-in is at `/admin/login`.

The first successful startup creates the initial admin account and the six portfolio categories. The admin account is created only when the configured username/email do not already exist; changing environment credentials later does not overwrite an existing account. Do not commit `.env` or send credentials to a browser/client bundle.

## Admin features

- **Projects:** create, search, filter, edit and delete portfolio entries; explicitly classify work as unclassified, a Concept Project, or a Client Project.
- **Image storage:** upload JPG/JPEG, PNG and WebP files up to 10 MB. Files are held in memory only for validation and sent to Cloudinary; MongoDB stores their secure URL and Cloudinary public ID. Render's ephemeral disk is not used for permanent images.
- **Categories:** add categories for public filters. Categories with designs cannot be deleted until those designs are moved or removed.
- **Messages:** review contact enquiries and mark them new, read or archived; delete messages when no longer needed.
- **Studio settings:** edit public contact details, Instagram/Behance/LinkedIn links and tagline. Saved changes appear immediately.
- Contact enquiries collect a name, email, subject, service, and message; new entries are validated before saving.
- Existing portfolio records remain intact and unclassified until an administrator assigns a project type. No existing client work is automatically relabeled as a concept.
- Public pages include page-specific titles/descriptions, Open Graph metadata, canonical URLs, `/sitemap.xml`, and `/robots.txt`.

Image upload checks both the submitted media type and the file signature. When replacing or deleting a design, the database is updated and the old Cloudinary asset is removed. If Cloudinary cleanup fails, the portfolio change is still applied and the admin receives a warning; the server logs the cleanup error.

## Deploy to Render

1. Create a MongoDB Atlas database and allow connections from your Render service. Use a least-privilege database user and URL-encode special characters in the connection string.
2. Create a Cloudinary account and note its cloud name, API key and API secret.
3. Create a Render **Web Service** from this repository. Use:
   - Build command: `npm ci`
   - Start command: `npm start`
   - Health check path: `/health`
4. Add these environment variables in Render's service settings. Keep all secrets in Render's environment configuration:

   | Variable | Value |
   | --- | --- |
   | `NODE_ENV` | `production` |
   | `MONGODB_URI` | Atlas connection string |
   | `SITE_URL` | Public HTTPS URL for the deployed site |
   | `SESSION_SECRET` | Long, unique random value |
   | `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name |
   | `CLOUDINARY_API_KEY` | Cloudinary API key |
   | `CLOUDINARY_API_SECRET` | Cloudinary API secret |
   | `ADMIN_USERNAME` | Initial admin username |
   | `ADMIN_EMAIL` | Initial admin email |
   | `ADMIN_PASSWORD` | Unique strong initial password |
   | `PORT` | Omit; Render supplies this automatically |

5. Deploy. Visit `/admin/login` on the deployed service and sign in with the initial admin credentials.

`render.yaml` is also included for a basic Render Blueprint configuration; secret values remain manual environment settings. HTTPS is required in production for secure session cookies. The application trusts the single proxy in front of the Render service.

## Security and operations

- Session data is stored in MongoDB with a seven-day expiry; session cookies are HTTP-only, same-site and secure in production. Session IDs are regenerated after login.
- Admin routes require a session. Mutating forms are protected by CSRF tokens, and login is rate-limited.
- Helmet security headers, server-side validation, bounded request bodies, image size/type/signature checks, and escaped Handlebars output are enabled.
- Contact-form data and portfolio content are stored in MongoDB. Configure Atlas backups/retention to meet your operational needs.
- The default admin password is never exposed in frontend code. To rotate the initial account password after setup, update the stored admin hash through a controlled database operation or add a dedicated password-rotation workflow before production use.

## Checks

```sh
npm test
npm run check
```

The tests cover all Handlebars views, public routes and SEO endpoints, portfolio category filtering, session-protected dashboard access, CSRF-protected contact submissions, and supported image signatures. End-to-end authenticated project CRUD, live MongoDB/Cloudinary uploads, and deployment still require valid service credentials and should be verified in the target environment.
