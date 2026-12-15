# Syed Abdul Kareem — AI Builder Portfolio

- **Live Canonical Portfolio:** [syedabdulkareemportfolio.syedabdulkareempersonal.workers.dev](https://syedabdulkareemportfolio.syedabdulkareempersonal.workers.dev/)
- **Services:** [AI App Development](https://syedabdulkareemportfolio.syedabdulkareempersonal.workers.dev/services/ai-app-development/) · [AI Websites & Landing Pages](https://syedabdulkareemportfolio.syedabdulkareempersonal.workers.dev/services/ai-website-development/) · [AI Video Production](https://syedabdulkareemportfolio.syedabdulkareempersonal.workers.dev/services/ai-video-production/) · [AI Marketing & Brand Content](https://syedabdulkareemportfolio.syedabdulkareempersonal.workers.dev/services/ai-marketing-content/)
- **LinkedIn:** [linkedin.com/in/syedabdulkareemofficial](https://www.linkedin.com/in/syedabdulkareemofficial/)

Static portfolio archive (no build step). Serve the folder with any web server:

```
python3 -m http.server 8000
```

- `index.html` — static content (canonical pointing to the primary Cloudflare Workers deployment)
- `css/styles.css` — styling, dark/light themes
- `js/main.js` — page behaviour, project cards and case studies
- `js/robot.js` — interactive 3D hero robot (Three.js, vendored in `js/vendor/`)
- `assets/` — images and self-hosted fonts
