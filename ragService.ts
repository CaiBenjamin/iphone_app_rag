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
  topK: number = 5,
): Memory[] {
  // Calculate similarity scores for all memories
  const now = Date.now();
  const memoriesWithScores = memories
    .filter(m => m.embedding && m.embedding.length > 0)
    .map(memory => {
      const similarityScore = cosineSimilarity(queryEmbedding, memory.embedding!);
      
      // Add recency boost: newer memories get a bonus
      // Memories less than 7 days old get up to 0.1 boost
      const ageInDays = (now - memory.timestamp) / (1000 * 60 * 60 * 24);
      const recencyBoost = Math.max(0, 0.1 * (1 - ageInDays / 7));
      
      return {
        memory,
        score: similarityScore + recencyBoost,
        similarity: similarityScore,
      };
    })
    .sort((a, b) => {
      // Primary sort by score (similarity + recency boost)
      if (Math.abs(b.score - a.score) > 0.05) {
        return b.score - a.score;
      }
      // If scores are very close, prefer more recent
      return b.memory.timestamp - a.memory.timestamp;
    })
    .slice(0, topK);

  // Return memories with score > threshold (0.3 is a lower threshold to be more inclusive)
  return memoriesWithScores
    .filter(item => item.similarity > 0.3)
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

    // Create context from memories, sorted by recency (most recent first)
    const sortedMemories = [...relevantMemories].sort(
      (a, b) => b.timestamp - a.timestamp,
    );
    
    const context = sortedMemories
      .map((m, i) => {
        const date = new Date(m.timestamp).toLocaleDateString();
        return `${i + 1}. [${date}] ${m.text}`;
      })
      .join('\n');

    const response = await axios.post(
      'https://api.openai.com/v1/chat/completions',
      {
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content:
              'You are a helpful assistant that answers questions based on the user\'s saved memories. Be concise and direct. If there are multiple relevant memories, present ALL of them with their specific details (dates, times, differences). Only mention conflicts if memories directly contradict each other. If the information is in the memories, extract and present it clearly. If not, say you don\'t have that information.',
          },
          {
            role: 'user',
            content: `Based on these memories (ordered by date, newest first):\n\n${context}\n\nQuestion: ${query}`,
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

// Detect if a new memory conflicts with existing ones
export async function detectConflictingMemories(
  newMemoryText: string,
  newMemoryEmbedding: number[],
  existingMemories: Memory[],
): Promise<Memory[]> {
  const conflictThreshold = 0.75; // High similarity indicates same topic
  
  const conflicts = existingMemories
    .filter(m => m.embedding && m.embedding.length > 0)
    .map(memory => ({
      memory,
      similarity: cosineSimilarity(newMemoryEmbedding, memory.embedding!),
    }))
    .filter(item => item.similarity > conflictThreshold)
    .map(item => item.memory);

  return conflicts;
}

