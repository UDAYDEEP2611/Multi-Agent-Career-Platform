// Splits long text into overlapping chunks for retrieval.
//
// Chunks end on sentence or line boundaries, are at most `size` characters
// (a single longer sentence is cut on word boundaries), and each one starts
// with the last `overlap` characters' worth of whole sentences from the chunk
// before, so a fact that straddles a boundary is still found whole. A
// heading, when given, is put in front of every chunk ("contextual chunk
// headers"), so a chunk from the middle of a document still says what it's
// about.

// Sentences end at . ! or ? followed by a space, or at a line break, so
// "m5.xlarge" and "node.js" stay whole
function sentencesOf(text, size) {
  const pieces = String(text || "").split(/\n+/).flatMap((line) => line.split(/(?<=[.!?])\s+/));
  const out = [];
  for (const piece of pieces.map((item) => item.replace(/\s+/g, " ").trim()).filter(Boolean)) {
    if (piece.length <= size) {
      out.push(piece);
      continue;
    }
    // A run-on sentence: cut on words
    let line = "";
    for (const word of piece.split(" ")) {
      if (line && line.length + word.length + 1 > size) {
        out.push(line);
        line = "";
      }
      line = line ? `${line} ${word}` : word.slice(0, size);
    }
    if (line) out.push(line);
  }
  return out;
}

// [{ n, text, chars }]
function chunkText(text, { size = 800, overlap = 120, heading = "", maxChunks = 200 } = {}) {
  const room = Math.max(100, size - (heading ? heading.length + 1 : 0));
  const sentences = sentencesOf(text, room);
  const chunks = [];
  let current = [];
  let length = 0;
  let fresh = 0; // sentences not yet in any chunk

  const flush = () => {
    if (!current.length) return;
    const body = current.join(" ");
    chunks.push({ n: chunks.length, text: heading ? `${heading}\n${body}` : body, chars: body.length });
    // Carry whole sentences from the end, up to the overlap
    const carried = [];
    let carriedLength = 0;
    for (let index = current.length - 1; index > 0; index -= 1) {
      if (carriedLength + current[index].length > overlap) break;
      carried.unshift(current[index]);
      carriedLength += current[index].length + 1;
    }
    current = carried;
    length = carriedLength;
    fresh = 0;
  };

  for (const sentence of sentences) {
    if (chunks.length >= maxChunks) break;
    if (length + sentence.length + 1 > room && current.length) flush();
    current.push(sentence);
    length += sentence.length + 1;
    fresh += 1;
  }
  // The last chunk, unless it would only repeat the overlap
  if (chunks.length < maxChunks && fresh) flush();
  return chunks;
}

module.exports = { chunkText };
