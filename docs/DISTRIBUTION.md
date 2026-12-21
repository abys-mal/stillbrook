# Build and install Stillbrook

Use Node.js 24.21.0 and npm. For Windows x64, also install Rust with the MSVC target, MSVC C++ build tools, a Windows SDK and Edge WebView2. [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)

From a clean copy of the reviewed source:

~~~powershell
npm ci
npm run check
npm test
node --test tools/check-release-content.test.mjs tools/release-baseline.test.mjs tools/production-release.test.mjs
npm run verify:public -- source
npm run verify:public -- inputs
npm run build:public
$env:STILLBROOK_RELEASE_VERSION = '0.1.0'
$env:STILLBROOK_RELEASE_COMMIT = git rev-parse HEAD
npm run build:pages
~~~

The pinned output inventories are for the Windows build environment used by both production workflows. The Pages bundle uses the official /stillbrook/ base. Build checks cover the full file inventories and exact service-worker precache. See the [public content scope](PUBLIC-DISTRIBUTION-CONTENT.md) and [third-party and source companion notices](THIRD_PARTY.md).

## Install from the official release

Use the [official release page](https://github.com/abys-mal/stillbrook/releases/latest). On Windows x64, run Stillbrook_0.1.0_x64-setup.exe for a per-user installation. Windows may need internet access to install WebView2. For portable use, launch Stillbrook_0.1.0_x64-portable.exe from a writable folder. Keep its adjacent **Stillbrook Data** folder when moving or updating it.

For the [web app](https://abys-mal.github.io/stillbrook/), allow the first online load to cache the content before using it offline. Use your browser’s install option where available. See the [user guide](USER-GUIDE.md) for backups and update behavior.
