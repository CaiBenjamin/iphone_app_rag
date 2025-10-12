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
  console.log(`🔍 RAG Search Debug:`);
  console.log(`Query: "${query}"`);
  console.log(`Total memories: ${memories.length}`);
  
  // ALWAYS start with simple keyword search - this should work 100% of the time
  console.log(`🎯 Starting with keyword search (bypassing embeddings for now)`);
  
  const results = performKeywordSearch(query, memories);
  console.log(`🎉 Keyword search returned ${results.length} results`);
  
  return results;
}

// Separate function for keyword search
export function performKeywordSearch(query: string, memories: Memory[]): Memory[] {
  console.log(`🔍 Keyword Search Starting`);
  console.log(`Query: "${query}"`);
  console.log(`Memories to search: ${memories.length}`);
  
  // Log all memories for debugging
  memories.forEach((memory, index) => {
    console.log(`Memory ${index + 1}: "${memory.text}"`);
  });
  
  // Very simple approach - check if ANY word from query appears in ANY memory
  const queryWords = query.toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(word => word.length > 2);
    
  console.log(`Query words: [${queryWords.join(', ')}]`);
  
  const matches = [];
  
  for (const memory of memories) {
    const memoryText = memory.text.toLowerCase();
    let score = 0;
    const matchedWords = [];
    
    for (const word of queryWords) {
      if (memoryText.includes(word)) {
        score += 1;
        matchedWords.push(word);
        console.log(`✅ MATCH: "${word}" found in "${memory.text}"`);
      }
    }
    
    if (score > 0) {
      matches.push({
        memory,
        score,
        matchedWords
      });
    }
  }
  
  console.log(`📊 Total matches found: ${matches.length}`);
  
  // Sort by score (number of matching words)
  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.memory.timestamp - a.memory.timestamp;
  });
  
  matches.forEach(match => {
    console.log(`Result: "${match.memory.text}" (score: ${match.score}, words: [${match.matchedWords.join(', ')}])`);
  });
  
  const results = matches.slice(0, 3).map(item => item.memory);
  
  // If still no results, return the most recent memory as absolute fallback
  if (results.length === 0 && memories.length > 0) {
    console.log(`⚠️ No keyword matches, returning most recent memory`);
    const mostRecent = memories.sort((a, b) => b.timestamp - a.timestamp)[0];
    return [mostRecent];
  }
  
  console.log(`🎯 Returning ${results.length} results`);
  return results;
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

