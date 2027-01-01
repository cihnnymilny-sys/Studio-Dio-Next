# Studio Dio Next

Studio Dio Next is a touch-friendly scene editor built with Vite, Three.js, and Capacitor. It includes a template library, locally saved projects, a rendered 3D workspace, Explorer and Properties panels, JSON import/export, and Android packaging.

## Current features

- Start from Baseplate, Classic Baseplate, Flat Terrain, Platformer, Laser Tag, or Obby Course templates.
- Search and filter templates; browse projects saved on the device.
- Add, select, move, scale, rotate, rename, recolor, lock, duplicate, and delete editor objects.
- Edit exact 3D position, dimensions, rotation, color, and material values; use a touch nudge pad and configurable snapping.
- Multi-select scene objects, measure the distance between the first two selections, and undo or redo up to 80 edits.
- Add a Guest Dummy to a project or spawn a temporary one for local play-testing. Move it with keyboard or touch controls without removing the saved edit-mode object.
- Create and save local cutscene timelines, add character keyframes, and generate a two-character fight-scene preset with pose, punch, kick, impact, camera shake, and slow-motion cues.
- Create Script, LocalScript, and ModuleScript source entries and edit their saved text. Script source is not executed.
- Zoom and pan the workspace, use touch-friendly panels, and preview the current scene.
- Save locally, import/export JSON projects, and export a local backup.
- Optional synthesized interface sounds with an on/off switch and volume setting.
- Optional OpenAI assistant integration through a Cloudflare Worker proxy. Chat Mode answers questions; Edit Mode can propose a limited, validated set of project changes for the app to apply.
- Edit Mode can read saved script source only when the user explicitly enables the script-source permission; AI project changes require confirmation and deletion has a separate confirmation.

This remains a scene editor, not Roblox Studio or a Roblox runtime. Guest Dummy play-testing and cutscenes are local scene simulations; they do not execute Luau, generate Roblox animation assets, or simulate Roblox physics/networking. Roblox authentication, official Creator Store importing, Luau execution, code completion/highlighting, terrain sculpting, Roblox animation authoring, cloud sync, sign-in, plug-ins, and multiplayer collaboration are not implemented. The optional OpenAI Worker connection uses an explicit user-provided backend and supports only its validated, limited edit actions; it does not expose an unrestricted public editing API.

This project is maintained separately from the original Studio Dio repository. The Android release workflow runs the Worker tests before building and emulator-checking the debug APK.

## Development

Requires Node.js 20.19+ and npm. For local Android builds, install Android Studio or the Android command-line SDK tools and use JDK 17.

```sh
npm ci
npm run dev
npm run build
npm run android:debug
npm run test:worker
```

The Android debug APK is signed with the standard debug key and can be installed for testing. A distributable Play Store release requires a release keystore and signing configuration.

## iOS

The current project contains an Android Capacitor platform only. Building an iOS app requires adding the matching Capacitor iOS platform package and building on macOS with Xcode and Apple signing credentials.

## OpenAI connection (Cloudflare Workers)

The AI connection is **not live until you deploy the Worker and configure your own credentials**. The app sends the OpenAI key once to the configured HTTPS Worker; the Worker verifies it with OpenAI, encrypts it using a Cloudflare secret, and stores only the ciphertext in D1. The raw key is not saved in browser storage, logged, included in source control, or embedded in the Android package. The signed 24-hour session token is stored locally; reconnect after it expires. Disconnect revokes the D1 entry. OpenAI requests use `store: false`, have a 30-second timeout, and are rate-limited by the Worker.

1. Create a Cloudflare account and install/use Wrangler: `npx wrangler login`.
2. Create the D1 database: `npx wrangler d1 create studio-dio-ai`. Copy the returned database ID into `wrangler.toml` in place of `replace-with-your-cloudflare-d1-database-id`.
3. Apply the schema: `npx wrangler d1 migrations apply studio-dio-ai --remote`.
4. Generate two separate random 32-byte values with `openssl rand -base64 32`. Set them as Worker secrets with `npx wrangler secret put CREDENTIAL_ENCRYPTION_KEY` and `npx wrangler secret put SESSION_SIGNING_KEY`; paste the generated values only into Wrangler's prompts. Never put them in this repository. Back up the encryption secret securely; changing it makes existing encrypted credentials unreadable.
5. Review `ALLOWED_ORIGINS` in `wrangler.toml` and include only the origins serving your app. Deploy with `npx wrangler deploy`. Cloudflare provides the Worker over HTTPS.
6. In Studio Dio, open **Settings → AI Connections**, enter the Worker HTTPS URL and your OpenAI API key, then choose **Connect**. The key field clears after the request. Use **Test** to verify the connection and load models available to that API account.

The Worker exposes `GET /api/health`, `POST /api/connect`, `GET /api/models`, `POST /api/test`, `POST /api/chat`, and `POST /api/disconnect`. Edit Mode accepts only a small allowlist of object/project actions; delete actions require confirmation, and script source is stored but never executed. Configure Cloudflare rate limits for `/api/connect` and `/api/chat` before sharing the Worker publicly. Do not report the AI as connected until the Worker is deployed and the in-app connection test succeeds.

## Roblox account connection

Roblox OAuth is not configured in this repository. A Roblox OAuth app must be registered by its owner in the Roblox Creator Dashboard, and requires a real redirect URI, public client ID, and a client secret held only by a deployed backend. This project does not collect Roblox passwords or claim to connect/sync/publish Roblox experiences. Do not enter a Roblox password or client secret into the app or a public GitHub page. See the [official Roblox OAuth2 reference](https://create.roblox.com/docs/cloud/auth/oauth2-reference) before registering an app; app registration, callback hosting, and backend secret configuration are prerequisites for implementing and verifying login.