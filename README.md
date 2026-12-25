# runglane

Find jobs across multiple sources, rank them against your preferences, and track applications. You can also manage résumés, tailor application materials, draft outreach, and fill application forms with the Chrome extension.

**Community** supports one account per installation and is the default for local installs. **Pro** supports multiple accounts. Both can use external AI services depending on configuration.

## Privacy and data sharing

Running runglane locally doesn’t keep every interaction on your computer.

- **Résumés:** The web app stores uploads locally unless you connect Google Drive. With Drive connected, new résumé uploads go there. The app also saves extracted text in its database.
- **AI:** Default job scoring works without an AI provider. When configured, services such as Google Gemini can receive résumé text, profile details, preferences and job descriptions for tasks including extraction, ranking and tailoring. This can happen during upload or background processing. Some installations also use OpenAI as a backup.
- **Job search and email:** Searches contact external job sites. If you connect Gmail, runglane can read relevant messages. AI processing can send message content to the configured provider.

See [data sharing and settings](docs/configuration.md) for provider choices and outreach consent.

## Run locally

Install Docker Desktop with Docker Compose and start it. [Download the source ZIP](https://github.com/virTripathi/next-opportunity/archive/refs/heads/main.zip), unzip it, and open a terminal in the extracted folder.

On a trusted network, run the following command. The default setup publishes the web and API ports to your network.

```sh
docker compose up -d --build --wait
```

Open [runglane](http://localhost:5173), create your account, and set your job preferences. The first build may take several minutes.

| Task                                                 | Command                               |
| ---------------------------------------------------- | ------------------------------------- |
| Stop                                                 | `docker compose stop`                 |
| Start again                                          | `docker compose start`                |
| Update after replacing the source in the same folder | `docker compose up -d --build --wait` |

Docker keeps your database and local documents in volumes between restarts. **Deleting those volumes removes that data.**

## Optional Chrome extension

1. Open [Extension](http://localhost:5173/extension), download the local ZIP and extract it.
2. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the extracted folder.
3. Return to the Extension page to connect it to runglane.

## Further reading

[Settings and privacy](docs/configuration.md) · [Development](CONTRIBUTING.md) · [Architecture](docs/architecture.md) · [API](docs/api.md) · [Deployment](DEPLOYMENT.md)

[MIT license](LICENSE)
