# Privacy

Stillbrook stores your library and settings on the device. It has no Stillbrook account, cloud sync, or first-party analytics or crash reporting. The Windows app uses local SQLite and WebView2 profile storage. The web app uses the current browser profile, including IndexedDB, local storage and caches. Browser storage policies and profile settings affect retention.

## When the app connects

| Activity | Connection |
| --- | --- |
| Opening the web app | GitHub Pages serves the app and its files. The browser may request updates to those files and the service worker. |
| Listening or saving a recording | The player contacts the recording host. The public catalog uses AudioTreasure, Faith, Hope and Love Foundation (FHL) and Capitol Hill Baptist Church’s media host. The provider can observe the requested file and ordinary connection information such as your IP address. Bundled MIDI accompaniment plays locally. |
| Checking for a Windows update | The updater contacts the official GitHub Releases endpoint. The portable edition checks availability and uses the official download link to update manually. Installed Windows users can disable app update requests in Advanced Update Settings. |
| Opening an external link | Your browser contacts the linked site. Its own privacy terms apply. |

Stillbrook does not send your notes, highlights, Scripture searches, progress, saved designs or backups to those services. An installer may fetch Microsoft Edge WebView2 when the runtime is missing.

## Backups and sharing

Backups may include personal notes, preferences, saved artwork or attachments. Export them to storage you control and share them only with intended recipients. Clearing a browser profile or site data can remove your library, and deleting a portable app’s adjacent **Stillbrook Data** folder removes its profile. Export a backup first. [Backup and transfer instructions](USER-GUIDE.md#backups-and-transfers)

For privacy questions, email [abysmal000@proton.me](mailto:abysmal000@proton.me).
