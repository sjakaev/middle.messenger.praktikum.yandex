# Kurlik
Welcome to **Kurlik** ("курлык", the sound a pigeon makes) — a messenger delivered by carrier pigeons, as described in RFC 1149. In other words, a modern web application for messaging, developed using cutting-edge frontend technologies. This project was created as part of the frontend developer course at Yandex and demonstrates my skills in building complex web applications from scratch.

## 📌 Project Description
**Messenger** is a single-page application (SPA) that provides full messaging functionality:

 - User registration and secure authentication.
 - Creation and management of chats.
 - Real-time message exchange using WebSocket.
 - Editing user profiles and avatars.
 - A user-friendly and intuitive interface.

## 🚀 Live Demo
Experience the application in action: [Messenger App](https://chat.llllllllllllllllllll.online/)

## 🎨 Design and UX
The application's design follows best UX/UI practices and is available for viewing on [Figma](https://www.figma.com/file/xfAVIutsi8BjZiuCPgpHxC/Chat_external_link?type=design&mode=design&t=SRZHPtClDfLOcBxf-1)
. Special attention has been paid to usability and responsive design.

## ✨ Key Features
 - **User Authentication**: Secure registration, login, and logout.
 - **User Profile**:
   - View and edit user information.
   - Change avatar.
 - **Chat Management**:
   - Create new chats.
   - Add and remove users in a chat.
   - Delete chats with action confirmation.
- **Messaging**:
   - Send text messages, smileys and pictures (paper clip, paste, drag-and-drop).
   - Edit messages and delete them, for yourself or for everybody.
   - Display message statuses.
   - Group messages by date.
   - Saved Messages: a chat with yourself for notes.
- **End-to-end encryption**: chats of two and Saved Messages are encrypted in the browser, the server stores only ciphertext.
- **Form Validation**: Client-side and server-side validation with informative error messages.
- **Responsive Design**: Support for various devices and screen sizes.

## 🛠 Technologies Used
### Frontend
- [**TypeScript**](https://www.typescriptlang.org/): Static typing for code reliability and scalability.
- [**Vite**](https://vitejs.dev/): Fast and efficient project bundling.
- [**SCSS**](https://sass-lang.com/): Use of variables, mixins, and nesting for style management.
- [**Handlebars.js**](https://handlebarsjs.com/): Template engine for creating reusable UI components.
- [**WebSocket API**](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API): Implementation of real-time messaging.
- [**ESLint**](https://eslint.org/): Maintaining consistent and high-quality code.
- [**Husky**](https://typicode.github.io/husky/): Automating code checks before commits.

### Backend
The project ships with its own backend (`server.js`, `server/`) that replaces the Yandex Practicum API and keeps the same contract:
- [**Express.js**](https://expressjs.com/): REST API under `/api/v2` (auth, users, chats, avatars) and static files.
- [**ws**](https://github.com/websockets/ws): Real-time messaging at `/ws/chats/:userId/:chatId/:token`.
- **SQLite** (built-in `node:sqlite`, Node.js 24+): Data is stored in `./data` (override with `DATA_DIR`).

### Testing
 - [**Mocha**](https://mochajs.org/): A feature-rich JavaScript test framework for running unit and integration tests.
 - [**Chai**](https://www.chaijs.com/): An assertion library that pairs with Mocha for writing readable and expressive test cases.

## 🏛️ Architecture and Approaches
 - **Component-Based Approach**: Dividing the interface into reusable components.
 - **Modular Structure**: Clear organization of files and modules by functionality.
 - **Design Patterns**: Using MVC and other patterns to simplify maintenance and scalability.

## 🔒 Security
 - **End-to-end encryption** (Web Crypto, no dependencies, `src/utils/e2e.ts`):
   - The password never leaves the browser: PBKDF2 (600k) and HKDF turn it into an auth key, sent instead of the password, and a wrap key.
   - Every user has an ECDH P-256 key pair; the private key is stored on the server wrapped with the wrap key (AES-GCM), so any device that knows the password can open it and the server cannot.
   - Chat keys come from ECDH between the two users (the own public key for Saved Messages); texts, captions and pictures are AES-GCM encrypted.
   - Group chats and the demo contacts are not encrypted; accounts made before encryption move over on their next sign-in.
 - **OWASP Top 10**: Implemented measures to protect against the most common web vulnerabilities.
 - **HTTPS and SSL**: Ensuring secure data transmission.

## 🚧 Development and Deployment
 - **Docker**: The frontend and the backend are built into one image and run with Docker Compose.
 - **Caddy**: Reverse proxy with automatic HTTPS in front of the app; REST API and WebSocket share one origin.

## 🔧 Installation and Running
Clone the repository and install dependencies:
```
git clone https://github.com/sjakaev/middle.messenger.praktikum.yandex.git
cd messenger.praktikum.yandex
npm install
```
Node.js 24+ is required (see `.nvmrc`).
### Scripts
- `npm run dev` — Launches the frontend in development mode with hot reloading (run `npm run server` alongside it for the API).
- `npm run server` — Runs the backend (and the built frontend from `dist`) on `PORT` (default 3000).
- `npm run build` — Builds an optimized production version.
- `npm start` — Runs the built application.
- `npm run test` — Runs tests with coverage report generation.
- `npm run lint` — Checks code for compliance with standards.

### Deploy and backups
- `scripts/deploy.sh` — deploys the committed state of the current branch to the server (uncommitted files never go out).
- `scripts/backup.sh` — daily backup on the server (cron), keeps the three newest archives.

### Docker
```
docker compose up -d --build
```
The app listens on `127.0.0.1:3000` (change with `PORT`), data is kept in the `messenger-data` volume. Put it behind a reverse proxy with HTTPS and WebSocket upgrade support.

## 📫 Contact Me
I am open to opportunities and collaboration. Contact me via email: r.sjakaev@gmail.com or through [LinkedIn](https://www.linkedin.com/in/siakaev/).
