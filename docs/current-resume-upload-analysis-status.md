# Current Resume Upload And Analysis Status

Date checked: 2026-04-26

## Short Answer

The resume upload and analysis flow now requires login and uses the database-backed analysis path.

- Anonymous users are redirected to `/login` before they can access the upload page, dashboard, processing page, or result pages.
- Logged-in users can upload a PDF resume and select a role.
- The frontend calls `POST /api/resume/upload` with the JWT token from cookies.
- The backend protects all resume routes with `authMiddleware`.
- The active upload route runs AI analysis through `uploadAndAnalyze`.
- The analysis is saved to the `resume_analyses` table with the authenticated `userId`.
- The uploaded PDF is saved to `uploads/resumes/{analysisId}.pdf`.
- The frontend receives the created analysis `id` and navigates to `/results/{id}`.
- The results page fetches the saved analysis and loads the protected PDF with an Authorization header.

## Login Requirement

Login is required for the upload and analysis flow.

Frontend enforcement:

- `AuthGate` is enabled in `apps/frontend/app/layout.tsx`.
- Public routes are limited to `/login` and `/signup`.
- All other frontend routes require an authenticated user.

Backend enforcement:

- `apps/backend/src/routes/resumeRoutes.ts` now applies `router.use(authMiddleware)`.
- Every `/api/resume/*` route requires a valid Bearer token.

## Current Upload Flow

Frontend path:

1. User logs in.
2. User opens `/`.
3. User selects a PDF through `UploadArea`.
4. User selects a job category through `JobCategorySelector`.
5. Clicking `Analyze My Resume` calls `handleStartAnalysis(file, category)`.
6. `handleStartAnalysis` routes to `/processing`.
7. `resumeApi.uploadResume(file, category)` posts multipart form data to `/api/resume/upload`.
8. The API interceptor attaches `Authorization: Bearer {token}` from the JWT cookie.
9. The backend analyzes and stores the result.
10. The frontend navigates to `/results/{analysisId}`.

Backend path:

1. `POST /api/resume/upload` passes through `authMiddleware`.
2. `multer` accepts only PDF files up to 10 MB.
3. `uploadAndAnalyze` validates `jobCategory`.
4. `analyzeResume` extracts text from the PDF and calls OpenAI.
5. The analysis result is inserted into `resume_analyses`.
6. The PDF is written to `uploads/resumes/{analysisId}.pdf`.
7. The response includes the stored analysis row and analysis payload.

## Viewing Analysis

Users can view analysis results through:

```txt
GET /api/resume/analyses/:id
```

The controller checks that the saved analysis belongs to the authenticated user before returning it.

The results page also loads the PDF from:

```txt
GET /api/resume/analyses/:id/pdf
```

The PDF viewer components attach the JWT token in the request headers, so protected PDF loading works with the authenticated route.

## Resume And Analysis Storage

Analysis data is saved in the database table:

```txt
resume_analyses
```

Stored fields include:

- `userId`
- `fileName`
- `jobCategory`
- `fullName`
- `overallScore`
- `sections`
- `summary`
- `suggestedFixes`
- `atsScore`
- `originalText`
- `highlightedText`
- `createdAt`

Uploaded PDFs are saved on disk at:

```txt
uploads/resumes/{analysisId}.pdf
```

## Current Scenario Matrix

| Scenario                                     | Current result                                                    |
| -------------------------------------------- | ----------------------------------------------------------------- |
| Anonymous user opens `/`                     | Redirected to `/login`                                            |
| Anonymous user uploads PDF through UI        | Blocked by frontend auth gate                                     |
| Anonymous user calls resume API directly     | Blocked by backend auth middleware                                |
| Logged-in user uploads PDF                   | Allowed                                                           |
| Logged-in user receives AI analysis          | Yes                                                               |
| Logged-in user analysis saved to DB          | Yes                                                               |
| Logged-in user PDF saved to disk             | Yes                                                               |
| Logged-in user is routed to results page     | Yes, using the created analysis id                                |
| Logged-in user views own analysis            | Allowed                                                           |
| Logged-in user views another user's analysis | Blocked by ownership check                                        |
| Dashboard lists analyses                     | Yes, for the authenticated user                                   |
| Dashboard new analysis buttons               | Navigate back to `/`                                              |
| Dashboard delete analysis                    | API route exists and deletes the row plus stored PDF when present |

## Verified

The following checks passed after the fixes:

```txt
pnpm --dir apps/backend build
pnpm --dir apps/frontend build
```
