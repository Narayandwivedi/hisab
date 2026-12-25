const Note = require("../models/Note");
const { HttpError, isId } = require("../utils/helpers");

const clean = (body) => ({
  title: String(body.title || "").trim(),
  body: String(body.body || "").replace(/\r\n/g, "\n"),
  pinned: Boolean(body.pinned),
});

const findOwn = async (req) => {
  if (!isId(req.params.id)) throw new HttpError("Note not found", 404);
  const note = await Note.findOne({ _id: req.params.id, userId: req.userId });
  if (!note) throw new HttpError("Note not found", 404);
  return note;
};

// Pinned first, then the most recently changed
const listNotes = async (req, res) => {
  res.json(await Note.find({ userId: req.userId }).sort({ pinned: -1, updatedAt: -1 }).lean());
};

const createNote = async (req, res) => {
  const data = clean(req.body);
  if (!data.title) throw new HttpError("Give the note a name");
  res.status(201).json(await Note.create({ ...data, userId: req.userId }));
};

const updateNote = async (req, res) => {
  const note = await findOwn(req);
  const data = clean(req.body);
  if (!data.title) throw new HttpError("Give the note a name");
  Object.assign(note, data);
  res.json(await note.save());
};

const deleteNote = async (req, res) => {
  await (await findOwn(req)).deleteOne();
  res.json({ message: "Note deleted" });
};

module.exports = { listNotes, createNote, updateNote, deleteNote };
