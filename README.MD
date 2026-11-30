# CodeCraftHub

A small learning platform where developers keep track of the courses they want
to take. It is a REST API built with Node.js and Express. Course data is kept
in a JSON file, so there is no database to set up. It has no login or user
accounts. The point is to learn REST API basics.

## Features

- Create, list, view, update and delete courses (full CRUD)
- Statistics: total courses and the count for each status
- Each course has:
  - `id`: a UUID the server generates
  - `name`: required
  - `description`: required (it can be an empty string)
  - `target_date`: required, the date you want to finish, as `YYYY-MM-DD`
  - `status`: required, one of `Not Started`, `In Progress` or `Completed`
  - `created_at`: a timestamp the server sets when the course is created
- Clear JSON errors for missing fields, invalid dates, invalid status values,
  courses that do not exist, and file read or write failures
- Creates `data/courses.json` (with `[]`) when the server starts, if the file
  does not exist
- Safe writes: the server writes to a temp file and then renames it, so a
  crash cannot leave a half-written data file

## Project structure

```
code-craft-hub/
├── server.js          # Express app: routes, validation, JSON file read/write (with beginner comments)
├── server.test.js     # One end-to-end test (node:test, no extra libraries)
├── data/
│   └── courses.json   # Created automatically at startup; ignored by git
├── package.json
└── README.MD
```

All the code is in `server.js`, so you can read the whole request flow in one
place. When it grows, a typical next step is to move the routes to
`routes/courses.js` and the file access to `courses-store.js`.

## How data is stored

`server.js` has three helpers:

- `ensureDataFile()` creates the `data/` folder and an empty `courses.json`
  (`[]`) if they are missing. It runs when the server starts and before every
  read, so deleting the file while the server runs is safe too.
- `readCourses()` reads the file and parses it into an array.
- `writeCourses(courses)` saves the whole array.

Writes are safe. `writeCourses` writes to `courses.json.tmp` first and then
renames it over `courses.json`:

```js
const writeCourses = courses => {
   const tempFile = `${DATA_FILE}.tmp`;
   try {
      fs.writeFileSync(tempFile, JSON.stringify(courses, null, 2));
      fs.renameSync(tempFile, DATA_FILE);
   } catch (error) {
      throw new ApiError(500, 'Could not save courses to the data file', error);
   }
};
```

A rename replaces the file in one step. If the app crashes in the middle of
a write, `courses.json` still holds the previous version, never half a file.

If the file cannot be read or written, or holds invalid JSON, the API returns
a `500` with a message that says what went wrong. The full error is printed
in the server terminal.

Every request reads the whole file, and requests that change data write the
whole file back. The helpers use the synchronous `fs` functions, so two
requests can never write at the same time. That is fine for one person on one
machine. If many people need to write at the same time, move to a database
(SQLite is a good first step).

IDs come from Node's built-in `crypto.randomUUID()`, so no extra package is
needed.

## Installation

You need **Node.js 20 or later** (`node -v` shows your version).

```bash
git clone <your-repo-url> code-craft-hub
cd code-craft-hub
npm install
```

## Running the application

```bash
npm start      # runs the server
npm run dev    # runs the server and restarts it when you save a file (nodemon)
npm test       # runs the test against a temporary data file
```

The server runs at `http://localhost:5000`. You can change it with environment
variables:

| Variable    | Default              | Purpose                    |
|-------------|----------------------|----------------------------|
| `PORT`      | `5000`               | Port the server listens on |
| `DATA_FILE` | `./data/courses.json`| Path of the JSON data file |

```bash
PORT=4000 npm start
```

## API endpoints

Base URL: `http://localhost:5000/api/courses`

| Method | Path               | Description            | Success status   |
|--------|--------------------|------------------------|------------------|
| GET    | `/api/courses`     | List all courses       | `200 OK`         |
| GET    | `/api/courses/stats` | Course counts        | `200 OK`         |
| GET    | `/api/courses/:id` | Get one course         | `200 OK`         |
| POST   | `/api/courses`     | Create a course        | `201 Created`    |
| PUT    | `/api/courses/:id` | Update a course        | `200 OK`         |
| DELETE | `/api/courses/:id` | Delete a course        | `204 No Content` |

Every error response has the same shape:

```json
{ "error": "Course not found: 32369d3b-208b-41eb-adf2-b3dda2685dab" }
```

| Status | When                                                         |
|--------|--------------------------------------------------------------|
| `400`  | Missing required fields, invalid `target_date`, invalid `status`, or the body is not valid JSON |
| `404`  | No course has that id, or the route does not exist           |
| `500`  | The data file could not be read or written, or is not valid JSON |

### Create a course

```bash
curl -X POST http://localhost:5000/api/courses \
  -H "Content-Type: application/json" \
  -d '{
    "name": "REST API Basics",
    "description": "Learn HTTP methods and status codes",
    "target_date": "2026-12-31",
    "status": "Not Started"
  }'
```

Response `201 Created`:

```json
{
  "id": "32369d3b-208b-41eb-adf2-b3dda2685dab",
  "name": "REST API Basics",
  "description": "Learn HTTP methods and status codes",
  "target_date": "2026-12-31",
  "status": "Not Started",
  "created_at": "2026-11-30T15:39:22.916Z"
}
```

All four fields (`name`, `description`, `target_date`, `status`) are
required. The server adds `id` and `created_at`; if you send them, they are
ignored.

### List all courses

```bash
curl http://localhost:5000/api/courses
```

Response `200 OK`: an array of courses (`[]` when there are none).

### Get course statistics

```bash
curl http://localhost:5000/api/courses/stats
```

Response `200 OK`:

```json
{
  "total": 3,
  "by_status": {
    "Not Started": 1,
    "In Progress": 2,
    "Completed": 0
  }
}
```

Every status is listed, even when its count is `0`.

### Get one course

```bash
curl http://localhost:5000/api/courses/32369d3b-208b-41eb-adf2-b3dda2685dab
```

Response `200 OK`: the course object. If the id does not exist, `404`:

```json
{ "error": "Course not found: 32369d3b-208b-41eb-adf2-b3dda2685dab" }
```

### Update a course

`PUT` supports partial updates: send only the fields you want to change.
Fields you leave out keep their current values. `id` and `created_at` never
change, and any other fields you send are ignored.

```bash
curl -X PUT http://localhost:5000/api/courses/32369d3b-208b-41eb-adf2-b3dda2685dab \
  -H "Content-Type: application/json" \
  -d '{"status": "In Progress"}'
```

Response `200 OK`: the full updated course.

The updated course is still validated, so `{"status": "Done"}` or
`{"name": ""}` returns `400`. An empty body returns `400` too:

```json
{ "error": "Send at least one field to update: name, description, target_date, status" }
```

### Delete a course

```bash
curl -i -X DELETE http://localhost:5000/api/courses/32369d3b-208b-41eb-adf2-b3dda2685dab
```

Response `204 No Content`, with an empty body.

### Error examples

Missing required fields (all missing fields are listed):

```bash
curl -X POST http://localhost:5000/api/courses \
  -H "Content-Type: application/json" \
  -d '{"name": "Only a name"}'
```

```json
{ "error": "Missing required fields: description, target_date, status" }
```

Invalid status:

```bash
curl -X POST http://localhost:5000/api/courses \
  -H "Content-Type: application/json" \
  -d '{"name": "X", "description": "Y", "target_date": "2026-12-31", "status": "Done"}'
```

```json
{ "error": "status must be one of: Not Started, In Progress, Completed" }
```

Invalid date (February has no 30th):

```json
{ "error": "target_date must be a real date in YYYY-MM-DD format" }
```

File error (for example, `courses.json` was edited by hand and is broken):

```json
{ "error": "The data file is not valid JSON. Fix or delete data/courses.json" }
```

## Troubleshooting

**`Error: listen EADDRINUSE: address already in use :::5000`**
Another program is using port 5000. Run `lsof -i :5000` to see which one.
On macOS this is often the **AirPlay Receiver**. Turn it off in System
Settings > General > AirDrop & Handoff, or start on another port:
`PORT=4000 npm start`.

**Requests to port 5000 return `403 Forbidden` with no JSON**
That is the macOS AirPlay Receiver answering, not CodeCraftHub. See the
item above.

**`Cannot find module 'express'`**
The dependencies are not installed. Run `npm install` in the project folder.

**`courses.with is not a function`, or `node --test` does not work**
Your Node.js is older than version 20. Upgrade it (for example with `nvm install 20`).

**`400 "Missing required fields..."` or `"Send at least one field to update..."` when the body looks correct**
You probably left out the `Content-Type: application/json` header. Without
it, Express does not parse the body, so every field is missing.

**`400 "Request body is not valid JSON"`**
Check for trailing commas, single quotes or unquoted keys. JSON needs double
quotes around keys and strings.

**`500 "The data file is not valid JSON..."`**
`data/courses.json` was probably edited by hand. The server terminal shows
the exact parse error. Fix the file, or delete it; the server creates a new
empty one.

**`500 "Could not read the data file"` or `"Could not save courses..."`**
The server cannot access `data/`. Check that the folder exists and that your
user can write to it (`ls -l data`). The terminal shows the real cause, for
example `EACCES` (no permission) or `ENOSPC` (disk full).

**A `courses.json.tmp` file is left in `data/`**
A write failed or the app stopped mid-write. `courses.json` is still the last
good version. You can delete the `.tmp` file.

**My courses disappeared**
Check that you started the server from the same folder, and that `DATA_FILE`
is not set to a different path.

**`npm run dev` says `nodemon: command not found`**
Run `npm install`. It installs nodemon as a dev dependency.
