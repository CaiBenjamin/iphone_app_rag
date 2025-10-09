import axios from 'axios';
import {config} from './config';

export type Memory = {
  id: string;
  text: string;
  timestamp: number;
  embedding?: number[];
};

// Calculate cosine similarity between two vectors
function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (!vecA || !vecB || vecA.length !== vecB.length) return 0;

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }

  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

// Generate embedding for a text using OpenAI
export async function generateEmbedding(text: string): Promise<number[]> {
  try {
    const response = await axios.post(
      'https://api.openai.com/v1/embeddings',
      {
        model: 'text-embedding-3-small',
        input: text,
      },
      {
        headers: {
          Authorization: `Bearer ${config.OPENAI_API_KEY}`,
          'Content-Type': 'application/json',
        },
      },
    );

    return response.data.data[0].embedding;
  } catch (error) {
    console.error('Error generating embedding:', error);
    throw error;
  }
}

// Find most relevant memories using semantic search
export function findRelevantMemories(
  query: string,
  queryEmbedding: number[],
  memories: Memory[],
  topK: number = 3,
): Memory[] {
  // Calculate similarity scores for all memories
  const memoriesWithScores = memories
    .filter(m => m.embedding && m.embedding.length > 0)
    .map(memory => ({
      memory,
      score: cosineSimilarity(queryEmbedding, memory.embedding!),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  // Return memories with score > threshold (0.7 is pretty similar)
  return memoriesWithScores
    .filter(item => item.score > 0.5)
    .map(item => item.memory);
}

// Generate a natural language answer using GPT
export async function generateAnswer(
  query: string,
  relevantMemories: Memory[],
): Promise<string> {
  try {
    if (relevantMemories.length === 0) {
      return "I couldn't find any relevant memories for your question. Try asking about something you've recorded.";
    }

    // Create context from memories
    const context = relevantMemories
      .map((m, i) => `${i + 1}. ${m.text}`)
      .join('\n');

    const response = await axios.post(
      'https://api.openai.com/v1/chat/completions',
      {
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content:
              'You are a helpful assistant that answers questions based on the user\'s saved memories. Be concise and direct. If the information is in the memories, extract and present it clearly. If not, say you don\'t have that information.',
          },
          {
            role: 'user',
            content: `Based on these memories:\n\n${context}\n\nQuestion: ${query}`,
          },
        ],
        temperature: 0.7,
        max_tokens: 150,
      },
      {
        headers: {
          Authorization: `Bearer ${config.OPENAI_API_KEY}`,
          'Content-Type': 'application/json',
        },
      },
    );

    return response.data.choices[0].message.content;
  } catch (error) {
    console.error('Error generating answer:', error);
    throw error;
  }
}

