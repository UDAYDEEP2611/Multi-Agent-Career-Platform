import { currentStore } from "../current";

// The server's knowledgeStore.js: the uploaded documents, kept in the demo data

export const knowledgeDocs = () => (currentStore().knowledgeDocs ||= []);

export async function documentsForSearch() {
  return knowledgeDocs().map((doc) => ({ id: doc.id, title: doc.title, chunks: doc.chunks, embeddingModel: doc.embeddingModel }));
}
