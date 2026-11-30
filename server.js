// ---------------------------------------------------------------------------
// CodeCraftHub: a tiny REST API for tracking courses you want to learn.
// Course data lives in a JSON file instead of a database.
// ---------------------------------------------------------------------------

// Express is the web framework that handles HTTP requests and responses.
const express = require('express');

// These modules are built into Node.js, so they need no `npm install`.
const fs = require('node:fs'); // reads and writes files
const path = require('node:path'); // builds file paths that work on every OS
const { randomUUID } = require('node:crypto'); // generates unique ids (UUIDs)

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

// The port the server listens on. You can override it: `PORT=4000 npm start`.
const PORT = process.env.PORT ?? 5000;

// Where course data is saved. Tests set DATA_FILE so they use a temporary file.
const DATA_FILE = process.env.DATA_FILE ?? path.join(__dirname, 'data', 'courses.json');

// The only values allowed in a course's `status` field.
const STATUSES = ['Not Started', 'In Progress', 'Completed'];

// Fields the client must send when creating or updating a course.
const REQUIRED_FIELDS = ['name', 'description', 'target_date', 'status'];

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

// An error that carries the HTTP status code and a message that is safe to
// show to the client. Route handlers throw it, and the error handler at the
// bottom of this file turns it into a JSON response.
class ApiError extends Error {
   constructor(status, message, cause) {
      super(message, { cause });
      this.status = status;
   }
}

// ---------------------------------------------------------------------------
// Reading and writing the JSON file
// ---------------------------------------------------------------------------

// ponytail: every request reads and writes the whole file with sync calls, so
// two writes can never overlap. Fine for one user; switch to a database (for
// example SQLite) if many people need to save at the same time.

// Writes the full list of courses to disk safely.
// We first write to a temporary file, then rename it over the real file.
// A rename is atomic: the real file is either the old version or the new
// version, never half-written, even if the app crashes in the middle.
const writeCourses = courses => {
   const tempFile = `${DATA_FILE}.tmp`;
   try {
      fs.writeFileSync(tempFile, JSON.stringify(courses, null, 2));
      fs.renameSync(tempFile, DATA_FILE);
   } catch (error) {
      throw new ApiError(500, 'Could not save courses to the data file', error);
   }
};

// Creates the data folder and an empty courses.json (`[]`) if they are missing.
// Called once when the server starts, and again before each read in case the
// file was deleted while the server was running.
const ensureDataFile = () => {
   if (fs.existsSync(DATA_FILE)) return;
   try {
      fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
   } catch (error) {
      throw new ApiError(500, 'Could not create the data folder', error);
   }
   writeCourses([]);
};

// Reads the file and returns the array of courses.
const readCourses = () => {
   ensureDataFile();

   let text;
   try {
      text = fs.readFileSync(DATA_FILE, 'utf8');
   } catch (error) {
      throw new ApiError(500, 'Could not read the data file', error);
   }

   // JSON.parse throws if the file was edited by hand and is no longer valid JSON.
   try {
      return JSON.parse(text);
   } catch (error) {
      throw new ApiError(500, 'The data file is not valid JSON. Fix or delete data/courses.json', error);
   }
};

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

// True when `value` is a real calendar date written as YYYY-MM-DD.
// The regex checks the shape; the Date check rejects dates like 2026-02-30.
const isValidDate = value =>
   typeof value === 'string' &&
   /^\d{4}-\d{2}-\d{2}$/.test(value) &&
   !Number.isNaN(Date.parse(value)) &&
   new Date(value).toISOString().startsWith(value);

// Checks a request body. Throws an ApiError (400 Bad Request) describing the
// first problem it finds, or does nothing when the body is valid.
const validateCourse = body => {
   // A field counts as missing if it is absent, null, or a blank string.
   const missing = REQUIRED_FIELDS.filter(field => {
      const value = body?.[field];
      return value === undefined || value === null || (typeof value === 'string' && !value.trim());
   });
   if (missing.length) throw new ApiError(400, `Missing required fields: ${missing.join(', ')}`);

   const { name, description, target_date, status } = body;
   if (typeof name !== 'string') throw new ApiError(400, 'name must be a string');
   if (typeof description !== 'string') throw new ApiError(400, 'description must be a string');
   if (!isValidDate(target_date)) throw new ApiError(400, 'target_date must be a real date in YYYY-MM-DD format');
   if (!STATUSES.includes(status)) throw new ApiError(400, `status must be one of: ${STATUSES.join(', ')}`);
};

// Finds the position of a course in the array, or throws 404 Not Found.
const findCourseIndex = (courses, id) => {
   const index = courses.findIndex(course => course.id === id);
   if (index === -1) throw new ApiError(404, `Course not found: ${id}`);
   return index;
};

// Builds a course object with only the fields we want to store.
// Copying fields one by one means extra fields in the request are ignored.
const toCourse = (body, id, createdAt) => ({
   id,
   name: body.name.trim(),
   description: body.description.trim(),
   target_date: body.target_date,
   status: body.status,
   created_at: createdAt
});

// ---------------------------------------------------------------------------
// The Express app and its routes
// ---------------------------------------------------------------------------

const app = express();

// Middleware that parses JSON request bodies into `req.body`.
// It only runs when the client sends the header `Content-Type: application/json`.
app.use(express.json());

// GET /api/courses: return every course.
app.get('/api/courses', (req, res) => {
   res.json(readCourses());
});

// GET /api/courses/stats: return how many courses there are, in total and per status.
// This route must come BEFORE `/api/courses/:id`. Express checks routes in
// order, and `:id` would otherwise match the word "stats" as an id.
app.get('/api/courses/stats', (req, res) => {
   const courses = readCourses();
   // Build { "Not Started": 2, "In Progress": 1, "Completed": 0 }.
   // Every status is listed, even when its count is 0.
   const byStatus = Object.fromEntries(
      STATUSES.map(status => [status, courses.filter(course => course.status === status).length])
   );
   res.json({ total: courses.length, by_status: byStatus });
});

// GET /api/courses/:id: return one course. `:id` is read from req.params.id.
app.get('/api/courses/:id', (req, res) => {
   const courses = readCourses();
   const index = findCourseIndex(courses, req.params.id);
   res.json(courses[index]);
});

// POST /api/courses: create a course. The server sets `id` and `created_at`.
app.post('/api/courses', (req, res) => {
   validateCourse(req.body);
   const course = toCourse(req.body, randomUUID(), new Date().toISOString());
   writeCourses([...readCourses(), course]);
   res.status(201).json(course); // 201 Created
});

// PUT /api/courses/:id: update a course. The client sends only the fields it
// wants to change, for example `{ "status": "Completed" }`.
// `id` and `created_at` always stay the same as before.
app.put('/api/courses/:id', (req, res) => {
   const courses = readCourses();
   const index = findCourseIndex(courses, req.params.id);

   // Keep only the fields a client may change. Anything else (like `id`) is ignored.
   const updates = Object.fromEntries(
      Object.entries(req.body ?? {}).filter(([field]) => REQUIRED_FIELDS.includes(field))
   );

   // An empty update is almost always a mistake, such as a missing
   // `Content-Type: application/json` header, so say so instead of doing nothing.
   if (!Object.keys(updates).length) {
      throw new ApiError(400, `Send at least one field to update: ${REQUIRED_FIELDS.join(', ')}`);
   }

   // Merge the changes over the stored course, then check the result is still
   // a valid course (so `{ "status": "Done" }` is rejected).
   const merged = { ...courses[index], ...updates };
   validateCourse(merged);
   const course = toCourse(merged, req.params.id, courses[index].created_at);
   writeCourses(courses.with(index, course)); // .with() returns a copy with one item replaced
   res.json(course);
});

// DELETE /api/courses/:id: remove a course.
app.delete('/api/courses/:id', (req, res) => {
   const courses = readCourses();
   const index = findCourseIndex(courses, req.params.id);
   writeCourses(courses.toSpliced(index, 1)); // .toSpliced() returns a copy without that item
   res.status(204).end(); // 204 No Content: success, nothing to send back
});

// Any request that did not match a route above ends up here.
app.use((req, res) => {
   res.status(404).json({ error: `Route not found: ${req.method} ${req.path}` });
});

// Error handler. Express sends any error thrown in a route here.
// Express knows this is an error handler because it takes four arguments,
// so keep `next` even though it is not used.
app.use((err, req, res, next) => {
   // express.json() throws this when the request body is not valid JSON.
   if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON' });

   // Our own errors carry a status code and a message that is safe to show.
   // Anything else is unexpected, so it becomes a 500 with a generic message
   // and internal details never reach the client.
   const status = err instanceof ApiError ? err.status : 500;
   const message = err instanceof ApiError ? err.message : 'Something went wrong on the server';

   // Log server-side failures (5xx), including the underlying cause, in the
   // terminal. Client mistakes (4xx) are not logged.
   if (status >= 500) console.error(err);

   res.status(status).json({ error: message });
});

// ---------------------------------------------------------------------------
// Start the server
// ---------------------------------------------------------------------------

// `require.main === module` is true only when you run `node server.js`.
// Tests import the app without starting a real server on port 5000.
if (require.main === module) {
   ensureDataFile();
   app.listen(PORT, () => console.log(`CodeCraftHub running at http://localhost:${PORT}`));
}

module.exports = { app };
