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
  const normalize = (s: string) => s.toLowerCase().replace(/[^\w\s]/g, ' ');
  const stem = (w: string) => {
    if (w === 'left') return 'leave';
    if (w.endsWith('s') && w.length > 3) return w.slice(0, -1);
    return w;
  };
  const queryWords = normalize(query)
    .split(/\s+/)
    .map(stem)
    .filter(word => word.length > 2);
  
  console.log(`Query words: [${queryWords.join(', ')}]`);
  
  const matches = [];
  
  const timestamps = memories.map(m => m.timestamp);
  const minTs = timestamps.length ? Math.min(...timestamps) : 0;
  const maxTs = timestamps.length ? Math.max(...timestamps) : 1;
  const range = Math.max(1, maxTs - minTs);
  for (const memory of memories) {
    const memoryText = normalize(memory.text);
    const stemmedText = normalize(memoryText)
      .split(/\s+/)
      .map(stem)
      .join(' ');
    let termMatches = 0;
    const matchedWords = [] as string[];
    for (const word of queryWords) {
      if (stemmedText.includes(word)) {
        termMatches += 1;
        matchedWords.push(word);
        console.log(`✅ MATCH: "${word}" found in "${memory.text}"`);
      }
    }
    if (termMatches > 0) {
      const recencyBoost = 0.5 + 0.5 * ((memory.timestamp - minTs) / range);
      const score = termMatches + recencyBoost;
      matches.push({ memory, score, matchedWords });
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
  
  const results = matches.slice(0, 5).map(item => item.memory);
  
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
    const mostRecent = sortedMemories[0];
    const recentDate = new Date(mostRecent.timestamp).toLocaleDateString();
    const older = sortedMemories.slice(1);
    const olderContext = older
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
              'You answer using the user\'s saved memories. Rules:\n- If multiple DISTINCT items match the query (e.g., multiple meetings or events), LIST THEM ALL clearly (bullets or concise lines) with dates/times.\n- If multiple memories conflict about the SAME item/location, the MOST RECENT wins; mention older conflicting entries briefly with dates.\n- Be concise and direct; do not invent details not present in memories.',
          },
          {
            role: 'user',
            content: `Most recent memory [${recentDate}]: ${mostRecent.text}\n\nOlder related memories:${older.length ? `\n${olderContext}` : ' none'}\n\nQuestion: ${query}`,
          },
        ],
        temperature: 0.7,
        max_tokens: 220,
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

