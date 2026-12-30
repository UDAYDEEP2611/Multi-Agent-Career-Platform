<div align="center">
  <img src="client/public/uuv-logo.png" alt="UltraUnityVerse logo" width="110" />
  <h1>UltraUnityVerse</h1>
  <p><strong>A multi-agent AI career platform: your career, unified.</strong></p>
  <p>
    <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" alt="React 19" />
    <img src="https://img.shields.io/badge/Node.js-Express_5-339933?logo=node.js&logoColor=white" alt="Node.js and Express 5" />
    <img src="https://img.shields.io/badge/MongoDB-Database-47A248?logo=mongodb&logoColor=white" alt="MongoDB" />
    <img src="https://img.shields.io/badge/LangGraph-Multi--agent-1C3C3C" alt="LangGraph" />
    <img src="https://img.shields.io/badge/License-MIT-blue" alt="MIT License" />
  </p>
</div>

UltraUnityVerse keeps your whole career in one record, then turns it into portfolio websites and resumes. A team of AI agents helps you add details, change designs, customize resumes in plain English, and compare a resume with a job description.

<p align="center">
  <a href="https://udaydeep2611.github.io/Multi-Agent-Career-Platform/"><strong>▶ Try the live demo</strong></a>
  · no sign-up, nothing to install
</p>

![UltraUnityVerse home page](docs/images/home.png)

> Every screenshot uses a fictional demo profile, "Alex Morgan". All names, companies, and contact details are made up.

## Contents

- [Live demo](#live-demo)
- [Features](#features)
- [Screenshots](#screenshots)
- [What you can ask the resume chat](#what-you-can-ask-the-resume-chat)
- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Run it locally](#run-it-locally)
- [Optional settings](#optional-settings)
- [Useful commands](#useful-commands)
- [Host it online](#host-it-online)
- [Project structure](#project-structure)
- [Security and privacy](#security-and-privacy)
- [Project status](#project-status)
- [Author](#author)
- [License](#license)

## Live demo

**[udaydeep2611.github.io/Multi-Agent-Career-Platform](https://udaydeep2611.github.io/Multi-Agent-Career-Platform/)**

Choose **Try the demo** and pick an account. Each one is a made-up person with a full career record:

| Account | Who they are |
|---|---|
| Thessaly Varnhouse | AI Engineer |
| Corvin Ashdale | Software Engineer |
| Lila Moore | Fashion Architect |
| Amberson Gabby | Admin: a switch in the top bar flips between the admin console and their own user pages |

Or choose **Create an account** to sign up with a username, email and password and build your own portfolio. Your account is kept in your browser until you delete it, and you sign in to it like the full app, including **Forgot password**. **Continue as a guest** starts an empty account for 6 hours; choose **Keep this account** to turn it into your own.

What to try:

- Open the **Assistant** (bottom right) and tap a suggestion, or type "add Kubernetes to my skills" or "make a dark blue Aurora design called Midnight".
- Open any resume design, choose **Customize**, and try "hide the internship", "move education to the right column", or "rewrite my summary to sound more senior".
- Open **JobPilot**, pick a sample job or paste your own, and see the match, the evidence, and suggested rewrites.
- Open **CV Maker**, choose what to include, and build a resume, with or without AI. Click any part of it to edit it, and save it as a PDF.
- Open a design under **My Resumes** and click any part to edit it, add an entry, or remove one from that resume only. Drag skills to reorder them.
- Tell the assistant "remember that I'm targeting ML engineer roles", then ask "what do you remember about me?". Clear the chat and ask "what did we talk about last time?". See and delete it all under **Agent Memory**.
- Under **Knowledge Docs**, paste some notes or upload a PDF, Word or text file, then ask the assistant about them.
- Sign in as the admin and open **MCP Status** to see the MCP tool calls the agents made in your browser, with latency and errors, and run a probe.
- Paste a job posting's link (Greenhouse, Lever, Ashby or a careers page) into Cover Letter, JobPilot, CV Maker or a new Job Tracker card and press **Get details**.
- Open **Career Tools → Cover Letter**, pick a sample job, choose a length and press **Write the letter**. Edit it on the page, copy it, or export it as a PDF.
- Open **Job Tracker** to see the sample person's applications on a board, drag one to the next stage, or press **Track this job** on a Resume Check in JobPilot's Log Book.
- Edit anything. Changes stay in your browser until you choose **Reset demo**, and every agent change has an **Undo** button.

The demo runs without a server. Its data comes from JSON, and the agents and CV Maker run in your browser, with Mistral Small 3.1 through a small Cloudflare Worker. The Contact Us form and newsletter sign-up are kept as JSON by that Worker. Sign-up, sign-in, keeping a guest account and changing or resetting a password follow the server's rules (`server/services/auth/`), with accounts kept in your browser (passwords as salted PBKDF2 hashes). Forgot password shows the reset email on screen instead of sending it. Knowledge documents can be PDF, Word, RTF or text, read in your browser. Other file uploads (images, resume files for JobPilot) need the full app.

## Features

### Portfolio builder

Record your career once, then reuse it everywhere:

- Profile, professional summary, skills, and certifications
- Up to 250 skills: up to 55 important ones, of which the first 15 are very important (5 stars, always on your resumes) and the rest have at least 4 stars. You choose which other skills go on your resumes
- Work experience and education, with their own projects, tasks, and attachments
- Personal projects, achievements, volunteering, publications, patents, and interests
- Courses outside your degrees (provider, completion date, certificate link, skills learned) the languages you speak, with a proficiency from Basic to Native, and test scores (GRE, IELTS, an exam), each optionally linked to one of your degrees or jobs
- Recommendations from people you've worked with
- Separate switches for showing an entry in your portfolio or on your resumes

### 45 portfolio designs

View your portfolio in 45 designs, each in light and dark mode, grouped into Minimal, Creative, Classic, Playful, Developer, and Professional. You can also create a custom version in chat, for example: "Make a dark green Slate called Forest and hide projects".

### 28 resume designs

Choose from one-column and two-column designs, change the colour, choose what each resume shows, and save it as a PDF.

Click any part of a resume to edit it in place. Edits and new entries apply to every resume design, while removing an entry or skill takes it off that design only, with a **Bring back** link. Drag skills, or use Alt and the arrow keys, to reorder them. Your portfolio itself never changes.

### CV Maker

Build a plain, ATS-focused resume from your portfolio and tailor it to a job description. Click any part of the finished resume to edit it, and see the change as you type.

### JobPilot resume match

Upload a resume as a PDF, DOCX, RTF, or TXT file and paste a job description. JobPilot then:

- Scores the match requirement by requirement
- Shows the evidence behind each score
- Tells apart skills that are only listed from skills shown in real work
- Runs a separate ATS check
- Suggests rewrites of your own bullets that name what the job asks for where your work already shows it, with the match and keyword scores before and after. It never adds a skill the resume doesn't support
- Saves each result to a Log Book for 72 hours

### Proof on resume lines

Every task point (a resume bullet, on an experience, education entry or project) has a fixed id and can carry proof: `proofUrl` (a link to a repo, demo, certificate or document), `proofNote` (one short line on what the link shows, up to 200 characters) and `proofStatus`: `none` (no proof yet, the default), `partly` (supports the claim but doesn't show all of it) or `proven` (anyone can open it and see the claim is true; this needs a link). The task endpoints take these fields when a point is added or edited; proof can be changed without resending the wording, and rewording or reordering a point keeps its proof. Points saved before proof existed read as `none`. The resume data (`gatherResumeData`, `GET /api/resume/sources`) lists each entry's `points` (`{ id, text, proofUrl, proofNote, proofStatus }`) next to its plain `bullets`. Resume designs and CV Maker versions read the points from the portfolio rather than keeping copies, so proof follows each point everywhere it appears. Rules: `server/services/resume/proof.js` (the demo keeps the same rules in `client/src/demo/demoStore.js`). Nothing shows it on screen yet.

### Cover Letter Writer

Paste a job description (or open it from a Job Tracker card's menu with **Write a cover letter**, which fills in the job description, company and role) and get a letter written from your real experience and projects. Choose a length: **Short** (3 paragraphs, about 180 words), **Medium** (4, about 275) or **Long** (5, about 385). The writer (`server/services/resume/coverLetter.js`, `POST /api/cover-letter`) runs JobPilot's matching on your whole portfolio (entries with Show in resume on), then builds the letter on the bullets that back the job's requirements, saying where each was done. When the AI is on, it writes the paragraphs, and every draft is checked: the right number of paragraphs and words, no number that isn't in your portfolio, no tool you haven't listed (the job's own wording is fine, but never a requirement the match found missing), no generic phrases, and no greeting or sign-off. A draft that fails is sent back once with the problem; if it fails again, or the AI is off, the letter is put together from the same evidence by rules. Beside the letter: what it draws on, and the required skills your portfolio doesn't show, which the letter never claims. The letter is editable on the page (every line, plus adding and removing paragraphs), kept for the tab across refreshes, and can be copied as text or exported as a PDF through the browser's print dialog (the letter alone, on US Letter, named "Your Name - Cover Letter - Company"). Writing a letter isn't recorded in the Activity Log. Up to 20 letters per 15 minutes, one at a time.

### Job links

The Cover Letter Writer, JobPilot, CV Maker and the Job Tracker can read a job posting from its link: paste it and press **Get details** to fill in the job description, company and title (the Job Tracker also fills in the location and pay, and only the fields you've left empty). The server (`server/services/match/fetchJobPage.js`, `POST /api/resume/job-from-url`) fetches the page, and `server/services/match/jobPage.js` reads it: Greenhouse and Lever links through their public posting APIs, other pages through the schema.org JobPosting data job boards publish for search engines (Ashby, Workday, SmartRecruiters and most careers pages), and any other page through its main text. Pay is read in US dollars, yearly or hourly. Links are checked before anything is fetched: http(s) on the usual ports only, no IP addresses or local names, and every connection's address (after each redirect too) must be public, so a link can't reach the server's own network or a cloud metadata address. Pages are read for up to 10 seconds and 3 MB; 30 links per 15 minutes. Sites that need a sign-in or block other apps (LinkedIn, Indeed) can't be read, and say so: paste the description instead. In the demo the AI proxy fetches the page (`POST /job-page`, public sites only, 10 a minute per visitor) and the browser reads it with the same code.

### Job Tracker

Track every job you apply for on a board: **Saved → Applied → Interview → Offer / Rejected**. Drag a card to another column, or use its Move menu (keyboard and phone friendly). Every stage stays in view at any width, in a wrapping grid: three stages on a row with the last two filling the second, two on a row on tablets, one under another on phones. In every stage, jobs with an interview coming up come first, the soonest at the top, with a Today / Tomorrow / in 3 days label; the order follows date changes and the passing days. The board keeps each stage short: its three latest jobs, one line each, then **+N more**, which opens the stage's own page in a new tab (for example `/dashboard/applications/applied`, with the breadcrumb Dashboard / Job Tracker / Applied) showing every job there in full. The stage chips above the board show each count and open the stage pages too. Each card has the company, title, job link, location, the dates of each stage (Applied, Offer and Rejected are filled in with today, in your time zone, the first time a card reaches them; the interview date is yours to set), notes, the pay offered (salary min / max per year and hourly rate min / max, in US dollars, shown on the card as $120k–$150k/yr or $60–$75/hr), the job description (postings often come down once a role is filled), the resume file you sent (PDF or DOCX, up to 10 MB; in the demo it stays in your browser), the resume version you sent (one of your My Resumes designs), and that job's Resume Check score. The job description and resume file are optional. JobPilot's Log Book deletes its entries after 72 hours, so the card keeps a copy of the score; **Track this job** on a Resume Check starts a card filled in from it. Up to 200 jobs, searchable by company, title, notes or job description.

### Career Prep

Four tools on one page, each in the main menu's **Career Prep** list (`/dashboard/career-prep`). All of them work without the AI and use it when it's on.

**Interview Prep.** Type the skills, a role or your own questions, or paste a job description (a Job Tracker card's **Prepare for the interview** fills in the role and the description). A pipeline (`server/services/careerPrep/interviewPrep.js`, LangGraph) builds the set:

1. **Planner.** Picks up to 6 topics and your own questions from what you typed (`topics.js`).
2. **Researcher.** Searches the web for each topic (`research.js`). Free sources are always used: Stack Overflow (the most-voted real questions and their top answers), Wikipedia (with the right page for names like Go or Kafka), dev.to, GitHub example projects and Microsoft Learn. With `BRAVE_SEARCH_API_KEY` set it also searches the whole web and reads question lists from the pages it finds. A source that fails is noted and skipped.
3. **Ranker.** Keeps the best matches: no broken-setup questions, no repeats.
4. **Interviewer.** Writes the questions: concepts, real questions, "tell me about the time you used X" from your own jobs and projects (or how you'd learn X when your portfolio doesn't show it), and behavioral questions. With the AI on, it adds scenario questions, and drops any that mention a number or a company your portfolio doesn't have.
5. **Answerer.** Gives the points to cover in each answer, with the links they came from.

Practice on the page: write an answer and get feedback on the points you covered, the tools you named and the story's shape (situation, what you did, result). The last 3 tries are kept for each question, with your progress across the set. Up to 20 sets, encrypted.

**Study Questions.** Pick a subject and a level (or every level) and get about 35 sample interview questions with answers to study (`study.js`, LangGraph: Planner → Researcher → Ranker → Professor → Assembler). It collects the most-voted real questions on Stack Overflow with their top answers (code and lines about the post left out), what the subject is from Wikipedia, and, with the AI on, questions with model answers written by the AI acting as a university professor of the subject: basics, intermediate and advanced, 5 at each level, checked to be on the subject and not repeats. Rules fill any gaps with the questions every subject has. Each answer is hidden until you choose to see it, and every question can be practiced like an interview question. Up to 20 sets, encrypted, kept apart from the interview sets.

**Ask a Professor.** Ask anything you're studying (`tutor.js`, LangGraph: Planner → Researcher → Ranker → Professor). It finds the subject and the words to search for, reads Wikipedia, the closest Stack Overflow questions' top answers, dev.to, Microsoft Learn and (with a Brave key) the whole web, keeps up to 8 sources, and the AI, acting as a university professor of the subject, answers in parts: the direct answer, how it works, an example, mistakes and trade-offs, and where it matters in practice and in interviews, citing the sources as numbered links. An answer that's too short is sent back once; citations to sources that don't exist are removed. Without the AI, the answer is what the closest sources say, quoted and linked. The last two answers go with a follow-up question for context. The conversation stays in the browser tab; nothing is stored on the server.

**Skill Gap Plan.** Takes the skills a Resume Check found missing (**Plan the missing skills** on the results, or on a Job Tracker card), a pasted job description, or skills you list, and makes a week-by-week plan for your hours a week (`gapPlan.js`): a course for each skill (a checked list of official courses and certifications in `learningCatalog.js`, then Microsoft Learn, then search links), a project idea built on your own work, with GitHub examples, an optional certification, and adding the skill to your portfolio. Tick steps off to track your progress; **Add to my Skills** puts a finished skill on your portfolio. Up to 10 plans, encrypted.

The API is under `/api/career-prep` (15 builds of interview sets, study sets or plans, and 60 practice answers or questions to the professor, per 15 minutes; one build at a time). In the demo the same code runs in the browser; Microsoft Learn and Brave go through the AI proxy (`POST /research`, 30 a minute per visitor), with the Brave key as the Worker's `BRAVE_SEARCH_API_KEY` secret.

### Portfolio assistant

A chat assistant is available throughout the dashboard:

| Agent | Example |
|---|---|
| **Data entry** | "I did my MS in CS at UNT, 2021 to 2023" |
| **Design** | "Use Playfair Display for headings" |
| **Q&A** | "Which projects used LangGraph?" |

| **Memory** | "Remember that I prefer short answers", "What did we talk about last time?" |

The data entry agent asks for any required details that are missing, then holds the entry for you to confirm. The Q&A agent answers from your own portfolio and lists its sources. When a request could mean more than one entry, the agents ask which one. Every change the agents make can be undone from the chat, one message at a time.

### Agent memory

The assistant remembers in three ways:

- **Short-term:** the last six turns of the open chat, about 600 tokens. Older turns are folded into a one-line summary, so a follow-up such as "which of those used Python?" is searched together with the question before it.
- **Long-term:** facts about you that last across conversations, such as goals ("I'm targeting ML engineer roles"), preferences ("keep answers short") and anything you ask it to remember. A newer fact of the same kind replaces the older one.
- **Episodic:** each conversation is summarized when it ends, after 30 quiet minutes or when you clear the chat. Past conversations are recalled by relevance blended with recency.

The **Agent Memory** page shows all of it, tests what a message would recall, and deletes any part.

### Knowledge documents and RAG

Upload PDF, Word, RTF, text or Markdown files, or paste text, on the **Knowledge Docs** page. Each document is cleaned and cut into chunks of up to 800 characters that end on sentences, with 120 characters of overlap and the document's title at the top of each chunk. Each chunk is embedded once, when the document is added. The Q&A agent searches these documents along with your portfolio: BM25 with stemming plus embeddings, merged by reciprocal rank fusion, keeping the best chunk of each source. The page shows each document's chunks and what a question would retrieve.

### MCP server

The portfolio tools that the agents use are also a Model Context Protocol server that other clients can connect to:

- **Transports:** in-process (the app's own agents), stdio (`npm run mcp`) and Streamable HTTP at `/mcp`. The HTTP endpoint is stateless, so any replica can answer, and it also runs as its own container (`npm run mcp:http`).
- **Access control:** personal access tokens from the **MCP Access** page. Only a hash is stored. Each token has read or read-and-write scope, an expiry and its own rate limit, and can be revoked. A connection lists only the tools its token allows, and **Test a token** connects with one to show which tools it gets.
- **Versioning:** each tool has a version and a scope, carried in `tools/list`, and the server version has a changelog (`server/mcp/toolPolicy.js`).
- **Monitoring:** every tool call from every transport is timed and recorded. `/mcp/health` and `/mcp/ready` serve container checks, and `/mcp/metrics` serves Prometheus.
- **Incidents:** an incident opens when a tool's error rate or p95 latency crosses its threshold, or when the readiness check fails. It resolves once the condition has been quiet for 5 minutes. The admin **MCP Status** page shows health, metrics for each tool and transport, recent errors and incidents, and lets admins acknowledge or resolve an incident and record its root cause and resolution. It also runs a synthetic probe.

### Accounts and administration

Session-based login, Google sign-in, password reset by email (the latest 3 links work for an hour; using one ends them all), activity logs shown as a terminal (one line per change or sign-in, with level tags, grep-style filtering and copy; the demo keeps its own in the browser), light and dark themes, and an admin console for users, sessions, databases, storage, system status, MCP status, and audit logs.

**Locked pages:** Agent Memory, Knowledge Docs, MCP Access and the Activity Log (with its sessions and storage panels) open only after two steps: your password (or Google sign-in again, for Google accounts), then a 4-digit PIN you choose the first time. They then stay open for 10 minutes, with a countdown, **Lock now** and **Change PIN**; the sidebar marks them with a lock. The server enforces it, not only the page: their API routes answer 423 while locked (`requireUnlocked` in `server/controllers/accountController.js`). The PIN is hashed with bcrypt; it can't be one digit repeated or a run like 1234. Five wrong PINs lock it for 15 minutes, and wrong tries are also limited to 5 per 15 minutes. Forgot the PIN? Resetting your password by email clears it, and you choose a new one at the next unlock. Unlocks, wrong PINs and PIN changes appear in the Activity Log. Guest accounts have nothing to protect, so their pages are open. MCP clients connecting with a token aren't affected. In the demo, sample accounts ask only for the PIN (they have no password), accounts made in the browser ask for both, and the unlock lasts for the tab.

**Guest accounts:** choose **Continue as a guest** to try the app without signing up. A guest account has no password and is deleted with all its data after 6 hours, or as soon as it signs out. Choose **Keep this account** at any time to give it a username, email and password and keep everything in it. Only 1 guest account can exist at once by default, and guests don't count towards the sign-up limit (see `MAX_GUESTS` and `GUEST_HOURS` in [Optional settings](#optional-settings)).

## Screenshots

### Dashboard

![Dashboard with portfolio progress and shortcuts](docs/images/dashboard.png)

### Assistant answering from your portfolio

![Assistant listing the portfolio sources behind its answer](docs/images/assistant.png)

### Portfolio designs

![Gallery of portfolio designs](docs/images/portfolio-gallery.png)

<table>
  <tr>
    <td width="50%"><img src="docs/images/portfolio-aurora.png" alt="Aurora portfolio design" /></td>
    <td width="50%"><img src="docs/images/portfolio-terminal.png" alt="Terminal portfolio design" /></td>
  </tr>
  <tr>
    <td align="center"><strong>Aurora</strong></td>
    <td align="center"><strong>Terminal</strong></td>
  </tr>
</table>

### Resume designs

![Gallery of resume designs](docs/images/resume-gallery.png)

### Customizing a resume in chat

![Resume chat changing the colour and skills layout](docs/images/resume-chat.png)

### JobPilot resume match

![Job match score with evidence for each requirement](docs/images/jobpilot-result.png)

### Custom error pages

![Custom 404 page with the logo and navigation](docs/images/error-404.png)

## What you can ask the resume chat

Each designed resume has its own chat. Changes apply to that resume unless you say otherwise.

| What you want | Try saying |
|---|---|
| Hide or restore an entry | "hide the Blood Bank project", "put back the Blood Bank project" |
| Remove one detail from an entry | "remove the grade in MS", "remove the location from Acme", "remove the dates from Blood Bank" |
| Remove contact details | "remove my phone number", "remove my LinkedIn", "remove my contact details" |
| Remove page sections | "hide the summary", "remove my headline" |
| Control how much is shown | "only 2 jobs", "only 1 project", "show all my certifications", "all skills" |
| Add or remove sections | "add interests", "add my languages", "show my courses", "add my test scores", "remove publications", "hide volunteering" |
| Move sections | "move Education to the right column", "put Projects before Experience", "move Skills to the top", "swap Education and Experience" |
| Change how skills look | "skills in boxes", "skills as a list", "skills as bars", "skills as dots", "skills on one line" |
| Change the colour | "make it navy", "default colour" |
| Change wording on the resume only | "change my summary to ...", "rename Projects to Things I built", "change AWS to Amazon Web Services" |
| Undo wording changes | "restore the original wording" |
| Apply a change more widely | "hide Docker from every resume", "hide Blood Bank from my portfolio" |
| Ask questions | "what's on this resume?", "what did I hide?", "which projects use LangGraph?" |
| Start over | "reset this resume" |

With a language model (Ollama in the full app, Workers AI in the demo), you can also ask for new wording, like "rewrite my summary to sound more senior". Without one, the chat still does everything in the table.

When a request could mean more than one entry, like "hide the engineer job" with two engineering jobs, the chat asks which one instead of guessing. Every change it makes has an **Undo** button.

The chat explains what it can't do, such as changing fonts, adding a photo, forcing a page count, translating a resume, or sending it for you.

## How it works

```mermaid
flowchart LR
    UI[React client] --> API[Express API]
    API --> DB[("MongoDB: one database per user")]
    API --> SUP[LangGraph supervisor]
    API --> RC[Resume customizer]
    SUP --> ENTRY[Data entry agent]
    SUP --> DESIGN[Design agent]
    SUP --> QA["Q&A agent"]
    ENTRY --> MCP[MCP portfolio tools]
    DESIGN --> MCP
    QA --> MCP
    RC --> MCP
    DESIGN -- A2A --> PD[Portfolio Designer agent]
    RC -- A2A --> PD
    API -- A2A --> ATS[ATS Reviewer agent]
    MCP --> DB
```

- **Routing:** the supervisor sends each chat message to the right agent using wording rules, trained intent models, and, when those aren't sure, a language model. If it's still unsure, it asks the user.
- **Agent actions:** agents read and change portfolio data through Model Context Protocol (MCP) tools.
- **Separate agents:** the ATS Reviewer and Portfolio Designer run on their own ports and communicate over the Agent2Agent (A2A) protocol.
- **Answers from your data:** hybrid RAG and GraphRAG search the user's own portfolio and uploaded documents. Long text is chunked with overlap and embedded once, at upload.
- **Memory:** the supervisor has a memory node for "remember", "forget" and "what do you remember". The Q&A agent gets recalled facts, past conversations and recent turns (`server/services/agents/memory.js`).
- **Fallbacks:** when Ollama isn't running, rule-based and trained-model features keep working. Search falls back to keywords, and designs are planned in-process if the A2A agent is unavailable.
- **Checks on AI text:** rewritten resume text is rejected if it adds numbers or names that aren't in the user's portfolio.
- **Undo:** the MCP tools that change things record what each change replaced, so a chat answer's changes can be undone together.
- **Evaluation:** `server/eval/` plays 109 real chat requests through the agents and checks what each one did. The test suite fails if fewer pass than the saved baseline, so changes to rules or prompts are measured. `npm run eval:retrieval` measures search on 26 questions, adding one part of the pipeline at a time:

  | Configuration | recall@1 | recall@5 | MRR | Answer reaches the model |
  |---|---|---|---|---|
  | BM25, whole entries | 0.923 | 0.962 | 0.942 | 0.731 |
  | + chunking | 0.923 | 0.962 | 0.942 | 1.000 |
  | + section hints | 0.923 | 1.000 | 0.962 | 1.000 |

  Add `-- --embeddings` to include the hybrid configuration when an embedding model is running.

### How the demo runs without a server

```mermaid
flowchart LR
    B[Browser] --> A[Same LangGraph agents and MCP server]
    A --> J[("Demo data: JSON in the browser")]
    A -- model and embedding calls --> W[Cloudflare Worker]
    W --> M[Workers AI: Mistral Small 3.1, bge-base-en-v1.5]
```

The GitHub Pages build bundles the server's own agents, MCP server and trained models. The few server files that use MongoDB, the file system or A2A are swapped for browser versions that use the demo data (see `client/vite.config.js`). The Worker (`ai-proxy/`) runs only the agents' own prompts, so it can't be used as a free general-purpose model. It also embeds text for semantic search (`/embed`) and fetches job posting pages for the job link reader (`/job-page`, public sites only). If it's unavailable, the agents use their rules and search uses keywords. The demo keeps agent memory, knowledge documents (PDF, Word, RTF or text, up to 5), MCP tokens, metrics and incidents, and password reset links in the browser. The demo admin's Overview, Databases, Storage and System pages are worked out live from that data (each account as a user database, sizes as kept in the browser), so they change as visitors edit. Rules shared by both, such as reset links (`server/services/auth/resetLinks.js`), token rules (`server/mcp/tokenRules.js`) and file checks (`server/utils/fileType.js`), are the same files in each. PDFs are read with pdf-parse's browser build, loaded only when a PDF is uploaded.

## Tech stack

| Area | Technologies |
|---|---|
| Client | React 19, Vite, React Router, Bootstrap, Axios |
| Server | Node.js, Express 5, Mongoose |
| Database | MongoDB |
| AI agents | LangGraph, LangChain, MCP, A2A |
| Language models | Ollama (`mistral` and `nomic-embed-text` by default); Workers AI (Mistral Small 3.1) for the demo |
| Machine learning | Python, scikit-learn, NLTK |
| Testing | Node.js test runner, Supertest, mongodb-memory-server, an agent evaluation set |
| Hosting | GitHub Pages (demo), Cloudflare Workers (demo's model), Render and MongoDB Atlas (optional, full app) |

## Run it locally

### Requirements

- Node.js (developed on v23)
- MongoDB running on your machine
- Optional: [Ollama](https://ollama.com), for AI writing and language model features

### 1. Get the code

```bash
git clone https://github.com/UDAYDEEP2611/Multi-Agent-Career-Platform.git
cd Multi-Agent-Career-Platform
```

### 2. Start the server

```bash
cd server
npm install
```

Create `server/.env`:

```env
PORT=5050
MONGODB_URI=mongodb://127.0.0.1:27017/portfolio
CLIENT_URL=http://localhost:5173
NODE_ENV=development
SESSION_SECRET=replace-with-a-long-random-string
```

Then start it:

```bash
npm run seed:skills
npm run dev
```

Check that it's running at <http://localhost:5050/api/health>.

### 3. Start the client

In a second terminal, from the project folder:

```bash
cd client
npm install
npm run dev
```

Open <http://localhost:5173>, then sign up. Passwords must be at least 12 characters. The client calls the API at `http://localhost:5050`; to use another address, set `VITE_API_URL` when you start or build the client.

### 4. Optional: turn on the language models

```bash
ollama pull mistral
ollama pull nomic-embed-text
```

## Optional settings

Add these to `server/.env` as needed:

| Variable | Purpose | Default |
|---|---|---|
| `OLLAMA_BASE_URL` | Ollama address | `http://127.0.0.1:11434` |
| `OLLAMA_MODEL` | Language model | `mistral` |
| `OLLAMA_EMBED_MODEL` | Embedding model | `nomic-embed-text` |
| `MAX_USERS` | Maximum number of accounts, admins included | `13` |
| `MAX_GUESTS` | Guest accounts at once (not counted in `MAX_USERS`), so 14 in all | `1` |
| `GUEST_HOURS` | How long a guest account lasts before it's deleted with its data | `6` |
| `STORAGE_LIMIT_MB` | Total upload storage | `260` |
| `USER_STORAGE_LIMIT_MB` | Upload storage per user | Total divided by `MAX_USERS` |
| `A2A_REVIEWER_PORT` | ATS Reviewer port | `5051` |
| `A2A_DESIGNER_PORT` | Portfolio Designer port | `5052` |
| `GOOGLE_CLIENT_ID` | Sign in with Google (the button is hidden until it's set) | Not set |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Email delivery | Not set |
| `CONTACT_EMAIL` | Where Contact Us messages are sent | `rajprasadverse@gmail.com` |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | AI check for skills | Not set |
| `MCP_HTTP_ENABLED` | Set to `false` to turn off the MCP HTTP endpoint at `/mcp` | `true` |
| `MCP_ALLOWED_ORIGINS` | Browser origins allowed to call `/mcp`, comma-separated, in addition to `CLIENT_URL` | Not set |
| `MCP_RATE_LIMIT` | MCP calls a minute per token | `120` |
| `MCP_METRICS_TOKEN` | Turns on Prometheus metrics at `/mcp/metrics` (send it as a bearer token) | Not set |
| `MCP_PORT` | Port for the standalone MCP server (`npm run mcp:http`) | `8765` |
| `FILE_STORAGE` | `gridfs` keeps uploaded files in MongoDB instead of on disk | `disk` |
| `AI_PROXY_URL`, `AI_PROXY_KEY` | Use the AI proxy for the language and embedding models when Ollama isn't running | Not set |
| `DATA_ENCRYPTION_KEY` | The master key that private data is encrypted with: 32 bytes as 64 hex characters or base64 (`openssl rand -hex 32`). Required in production; keep a copy, because the data can't be read without it. Without it, development uses a built-in development key and says so | Required in production |
| `ENCRYPT_ON_START` | Set to `false` to stop the server from running `npm run encrypt-data`'s step in the background after each start | `true` |
| `DATA_ENCRYPTION_OLD_KEYS` | Earlier master keys, comma-separated, still accepted for reading after a key change, until `npm run encrypt-data` has rewritten everything | Not set |
| `BRAVE_SEARCH_API_KEY` | Career Prep also searches the whole web with Brave Search (free plan available) | Not set |
| `STACKEXCHANGE_KEY` | Raises Career Prep's Stack Overflow limit from 300 to 10,000 calls a day | Not set |
| `GITHUB_TOKEN` | Raises Career Prep's GitHub search limit | Not set |
| `COOKIE_SECURE` | Set to `false` to run in production mode over plain http, such as Docker on localhost | Secure in production |

## Useful commands

Run these from `server/`:

| Command | What it does |
|---|---|
| `npm test` | Runs the server tests |
| `npm run seed:skills` | Loads the skill catalog |
| `npm run make-admin` | Gives an account admin access |
| `npm run encrypt-data` | Encrypts private data saved before encryption was turned on, and rewrites data made with an old key after `DATA_ENCRYPTION_KEY` changes. Safe to run again; the server also does this in the background after each start |
| `npm run mcp` | Starts the MCP server over stdio; set `PORTFOLIO_USER` to your username or email |
| `npm run agent:reviewer` | Runs the ATS Reviewer agent by itself |
| `npm run train:models` | Rebuilds the datasets and retrains the chat models (needs Python with scikit-learn, SciPy, and NLTK) |
| `npm run mcp:http` | Starts the MCP server over Streamable HTTP by itself (port `MCP_PORT`) |
| `npm run eval:retrieval` | Measures search (recall@k, MRR, nDCG, answer-in-context) with each part of the pipeline added in turn. Add `-- --verbose` to list the misses |
| `npm run eval` | Scores the agents on the evaluation set in `eval/cases.js`: real chat messages and what each must do. Add `-- --llm` to score them with Ollama, or `-- --update` to save a new baseline. `npm test` fails if fewer cases pass than the baseline |

From `client/`, `npm run deploy` builds the demo and publishes it to GitHub Pages. From `ai-proxy/`, `npm test` checks the Worker and `npm run deploy` publishes it to Cloudflare.

## Host it online

There are two ways to put this online.

**A public demo on GitHub Pages.** This shows the public pages and a demo with four made-up accounts: Thessaly Varnhouse (AI engineer), Corvin Ashdale (software engineer), Lila Moore (fashion architect) and the admin Amberson Gabby. The demo reads `client/src/demo/demoData.json` and needs no server. Visitors can edit the data, and their changes stay in their own browser until they reset the demo. JobPilot runs the server's rule-based matching in the browser on the demo person's resume, with sample results in the Log Book. The assistant (data entry, design and Q&A agents) and each resume's chat run in the browser too: the same LangGraph agents, MCP server and trained models, with the server's database files swapped for versions that use the demo data (see `client/vite.config.js` and `client/src/demo/agents/`). Without a language model the agents use their rules and trained models, as the full app does without Ollama; the AI proxy below adds one. CV Maker runs in the browser too (`server/services/resume/cvMaker.js`, the same steps the server streams), and so does the Cover Letter Writer (`server/services/resume/coverLetter.js`). So do forgot and reset password (the email appears on screen as a demo inbox), MCP tokens (tried with **Test a token**, since outside clients can't reach a browser) and PDF or Word knowledge documents. Image and resume file uploads need the full app. Normal builds leave all of this out. Publish it from `client/` with `npm run deploy`.

**A language model for the demo (optional).** `ai-proxy/` is a Cloudflare Worker that runs the demo agents' model calls on Workers AI (Mistral Small 3.1 by default). It runs only the agents' own prompts, listed by hash in `ai-proxy/src/allowedPrompts.json`, so it can't be used as a general-purpose free model. It accepts calls only from the sites in `ALLOWED_ORIGINS`, limits each visitor to 40 calls a minute and everyone together to 200, and caps request size. If it's down, over its limits or answers badly, the agents fall back to their rules.

The Worker also keeps the demo's Contact Us messages and newsletter sign-ups as JSON in Workers KV (free), with the same checks as the server and a limit of 5 a minute per visitor. Download them from `ai-proxy/` with `npm run submissions`, which writes `submissions.json` (not committed, because it holds people's details).

To set it up:

1. Create a free [Cloudflare](https://dash.cloudflare.com/sign-up) account.
2. From `ai-proxy/`, run `npm install`, then `npx wrangler login`, then `npm run deploy`. Deploying rebuilds the prompt list and runs the tests first. Note the `https://uuv-ai-proxy.<your-subdomain>.workers.dev` address it prints.
3. Put that address in `VITE_AI_PROXY_URL` in the `build:pages` script in `client/package.json`, then publish the demo again with `npm run deploy` from `client/`. The live demo uses `https://uuv-ai-proxy.uuv-ai-proxy.workers.dev`.

Workers AI's free allowance is 10,000 neurons a day. When it runs out, the agents use their rules until the next day. Change the model with `MODEL` and the embedding model with `EMBED_MODEL` in `ai-proxy/wrangler.toml`. Redeploy the Worker whenever an agent's prompt changes, because the prompt list is built from the code.

**In containers with Docker Compose.** `docker-compose.yml` runs the web app (port 5050), a standalone MCP server (port 8765, stateless, so it can be scaled apart from the app), MongoDB, and optionally Ollama. Each service has a health check: the MCP container's checks `/mcp/ready`.

```bash
SESSION_SECRET=$(openssl rand -hex 32) DATA_ENCRYPTION_KEY=$(openssl rand -hex 32) docker compose up --build
# With Ollama for the language and embedding models:
docker compose --profile ai up --build
docker compose exec ollama ollama pull mistral
docker compose exec ollama ollama pull nomic-embed-text
```

**On GPU servers and clusters (CUDA, Ansible, Kubernetes, Run:AI).** The language model (Ollama) and the chat models' training can run on NVIDIA GPUs. These files are checked (ansible-lint's production profile, Kubernetes schemas with kubeconform, and the training code on a GPU through Apple's MPS), but haven't been run on an NVIDIA cluster here.

- **CUDA training.** `server/ml/gpu_model.py` is a PyTorch network for the chat's classifiers that trains on CUDA when there's an NVIDIA GPU (MPS on Apple silicon, the CPU otherwise; pick with `TRAIN_DEVICE`). With PyTorch installed, `npm run train:models` compares it with the scikit-learn models and records where it trained in `model-card.json`. It's compared, not shipped, because the server runs only models it can reproduce without Python. `server/ml/Dockerfile.gpu` runs the whole training pipeline in a CUDA 12.4 container and writes the results to `/output`.
- **Docker with GPUs.** `docker compose -f docker-compose.yml -f docker-compose.gpu.yml --profile ai up -d` gives Ollama the host's GPUs; add `--profile train run --rm train` to retrain the models on a GPU into `./ml-output`. Needs the NVIDIA Container Toolkit.
- **Ansible.** `deploy/ansible/site.yml` installs Docker on every host and, on hosts in the `gpu` group, the NVIDIA driver (rebooting if it was missing) and Container Toolkit. It then checks that a CUDA container can see the GPU, deploys the app with Docker Compose (Ollama on the GPU on GPU hosts), pulls the models and waits for the health check. Secrets come from an ansible-vault file. Each step checks before it changes anything, so it's safe to run again. See the commands at the top of `site.yml`.
- **Kubernetes.** `kubectl apply -k deploy/k8s` runs the app and the MCP server (two replicas each), MongoDB, and Ollama on a GPU node (`nvidia.com/gpu: 1`, with the NVIDIA GPU Operator). Setup steps are in `deploy/k8s/kustomization.yaml`.
- **Run:AI.** `kubectl apply -k deploy/runai` hands two workloads to Run:AI's scheduler in the project `uuv`: a training job on one whole GPU that frees it when done, and Ollama on half a GPU (`gpu-fraction: "0.5"`), so two models can share one card within the project's quota.

**Connect an MCP client.** Make a token on the **MCP Access** page, which also shows the setup for your client. For Claude Code:

```bash
claude mcp add --transport http ultraunityverse https://your-host/mcp --header "Authorization: Bearer uuv_mcp_…"
```

**The full app on Render with MongoDB Atlas.** The live full app is at <https://ultraunityverse.onrender.com>; the demo's sign-in page links to it. `render.yaml` hosts the server and the app together, so sign-in cookies work in every browser.

1. In [MongoDB Atlas](https://www.mongodb.com/cloud/atlas), create a free cluster and a database user. Under Network Access, allow `0.0.0.0/0`, because Render's free plan has no fixed IP address. Copy the connection string and add a database name to it, such as `/uuv`.
2. In [Render](https://render.com), choose **New > Blueprint** and connect this repository.
3. When asked, paste the connection string as `MONGODB_URI`, and fill in the email settings (`SMTP_USER`, `SMTP_PASS` as a Gmail App Password, `MAIL_FROM`, `CONTACT_EMAIL`). Render makes `SESSION_SECRET` and `DATA_ENCRYPTION_KEY` itself; copy `DATA_ENCRYPTION_KEY` from the service's Environment page and keep it safe, because the private data can't be read without it. Data saved before encryption is encrypted by the server itself in the background after it starts (no Shell needed).
4. For the language model, make a key with `openssl rand -hex 32`. From `ai-proxy/`, run `npx wrangler secret put SERVER_KEY` and paste it, then `npm run deploy`. Paste the same key as `AI_PROXY_KEY` in Render. The server then uses the proxy for the model and embeddings, with a rate limit per signed-in user.
5. Deploy. To link the demo to it, build the demo with `VITE_FULL_APP_URL` set to the Render address (in the `build:pages` script) and publish it again.

Limits on the free plans:

- The service sleeps when idle, so the first visit afterwards takes about a minute.
- Uploaded files are kept in MongoDB GridFS (`FILE_STORAGE=gridfs` in `render.yaml`), because Render's free disk is wiped on every restart. They count towards Atlas's 512 MB. Locally they stay on disk under `server/uploads` (or `UPLOAD_DIR`).
- There's no Ollama on the host. With `AI_PROXY_URL` and `AI_PROXY_KEY` set, the agents use the AI proxy on Workers AI (free: 10,000 neurons a day); without them, they use their rules. Pointing `OLLAMA_BASE_URL` at a machine running Ollama works too.
- Atlas's free cluster allows 500 collections, and each account has its own database. `render.yaml` therefore allows 14 in all: `MAX_USERS` is 13, admins included, and `MAX_GUESTS` is 1 (also the app's defaults). A paid cluster can go higher.
- Password reset and contact emails need the `SMTP_*` settings.

## Project structure

```text
client/
  public/      Logo and icons
  src/
    api/       API calls
    demo/      The GitHub Pages demo: its data, and the agents in the browser
    pages/     App pages, portfolio designs, and resume designs
ai-proxy/      Cloudflare Worker: the demo's language and embedding models (optional)
Dockerfile, docker-compose.yml   The app, the MCP server, MongoDB and Ollama in containers
docker-compose.gpu.yml           NVIDIA GPUs for Ollama, and GPU retraining of the chat models
deploy/
  ansible/     Playbooks: Docker, the NVIDIA driver and Container Toolkit on GPU hosts, and the app
  k8s/         Kubernetes: the app, the MCP server, MongoDB, and Ollama on a GPU node
  runai/       Run:AI workloads: GPU training job, and Ollama on a GPU fraction
server/
  a2a/         ATS Reviewer and Portfolio Designer agents
  controllers/ Request handlers
  mcp/         MCP server and tools, HTTP transport, tokens, metrics and incidents
  ml/          Datasets and model training (gpu_model.py and Dockerfile.gpu train on CUDA)
  models/      Database models
  routes/      API routes
  services/    Agents and their memory, RAG, resume logic, job matching, and language processing
  eval/        Agent and retrieval evaluations
  tests/       Server tests
docs/images/   README screenshots
```

## Security and privacy

- Each user's portfolio is stored in that user's own database.
- Passwords are hashed with bcrypt, and sessions are stored in MongoDB.
- Private data is encrypted in the database with AES-256-GCM: agent memory, knowledge documents, chat history, the activity log, job applications, JobPilot uploads and results, chat drafts, and contact details (email, phone, address, gender, ethnicity). Each user's data has its own key, derived with HKDF-SHA-256 from `DATA_ENCRYPTION_KEY` and the user's ID, and each value carries a check that fails if it's changed, so a copy of the database is unreadable without the key (`server/services/security/fieldCrypto.js`, `server/models/plugins/encrypted.js`). What stays readable for sorting and the portfolio: names, dates, stages, scores and the public portfolio sections. Encrypted fields can't be searched by the database. Knowledge documents' search vectors aren't encrypted.
- The demo encrypts each account's saved data in browser storage the same way, under a master key kept in IndexedDB as a non-extractable Web Crypto key (`client/src/demo/demoCrypto.js`).
- Uploaded files are only served through endpoints that require login.
- Agent memory, knowledge documents, MCP access and the activity log need the password and a 4-digit PIN again, every 10 minutes.
- Sensitive routes, such as password reset and starting a guest account, are rate limited.
- Guest accounts are deleted with their whole database when their time is up or they sign out. The server also checks for expired guests every 15 minutes.
- Secrets stay in `server/.env`, which isn't committed to the repo.
- The demo's edits stay in the visitor's own browser; nothing is sent to a server except the agents' model calls to the Worker.
- The Worker accepts only the agents' own prompts, only from the demo's site, with per-visitor and total rate limits.

## Project status

- **Live demo:** [udaydeep2611.github.io/Multi-Agent-Career-Platform](https://udaydeep2611.github.io/Multi-Agent-Career-Platform/), with real AI through Workers AI.
- **Full app:** runs locally and is ready to host on Render and MongoDB Atlas; see [Host it online](#host-it-online).
- **Tests:** 479 server tests pass, and the agents pass all 109 cases of the evaluation set.

## Author

Created by **UltraUnityVerse Core**.

## License

Released under the [MIT License](LICENSE).
