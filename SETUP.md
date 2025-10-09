# Memory App - Setup Instructions

This is a personal memory app with RAG (Retrieval-Augmented Generation) capabilities that lets you save memories and intelligently search them using AI.

## 🚀 Features

- **Record Memories**: Save text-based memories with automatic AI embeddings
- **Semantic Search**: Ask questions in natural language to find relevant memories
- **AI Answers**: Get intelligent, natural language answers from your saved memories
- **Local Storage**: All memories persist locally on your device

## 📋 Prerequisites

1. **Node.js** (v20 or higher)
2. **Xcode** (for iOS development)
3. **CocoaPods** (for iOS dependencies)
4. **OpenAI API Key** - Required for RAG functionality

## 🔑 Getting Your OpenAI API Key

1. Go to [OpenAI's Platform](https://platform.openai.com/)
2. Sign up or log in to your account
3. Navigate to [API Keys](https://platform.openai.com/api-keys)
4. Click "Create new secret key"
5. Copy the key (you won't be able to see it again!)

## ⚙️ Setup

### 1. Install Dependencies

```bash
npm install
cd ios && LANG=en_US.UTF-8 bundle exec pod install && cd ..
```

### 2. Configure API Key

Open `config.ts` and replace `'your-api-key-here'` with your OpenAI API key:

```typescript
export const config = {
  OPENAI_API_KEY: 'sk-...',  // Your actual API key
};
```

**IMPORTANT**: The `config.ts` file is in `.gitignore` to prevent accidentally committing your API key. Never share or commit this file!

### 3. Run the App

```bash
# Start Metro bundler
npm start

# In another terminal, run on iOS
npm run ios
```

## 📱 How to Use

### Recording Memories

1. Open the app and go to the **Record** tab
2. Type a memory, for example:
   - "I left the sous vide in the second cabinet in the kitchen"
   - "My passport is in the blue drawer in my office desk"
   - "The WiFi password is SecurePass123"
3. Tap **Save Memory**
4. The app will generate an AI embedding for semantic search

### Asking Questions

1. Go to the **Ask** tab
2. Type a question, for example:
   - "Where is the sous vide?"
   - "Where did I put my passport?"
   - "What's the WiFi password?"
3. Tap **Search**
4. The app will:
   - Find semantically similar memories using embeddings
   - Display an AI-generated natural language answer
   - Show related memories below

## 🧠 How RAG Works

1. **Embedding Generation**: When you save a memory, the app sends it to OpenAI to generate a numerical vector (embedding) that captures the semantic meaning
2. **Semantic Search**: When you ask a question, it generates an embedding for your query and finds memories with similar embeddings using cosine similarity
3. **Answer Generation**: The most relevant memories are sent to GPT along with your question to generate a natural, contextual answer

## 💰 API Costs

The app uses:
- **text-embedding-3-small**: ~$0.00002 per 1K tokens
- **gpt-4o-mini**: ~$0.00015 per 1K input tokens

Example: Saving 100 memories and asking 50 questions ≈ $0.05

## 🔒 Privacy & Security

- All memories are stored **locally** on your device using AsyncStorage
- API calls to OpenAI use HTTPS encryption
- Your memories are only sent to OpenAI when:
  - Saving a new memory (for embedding generation)
  - Asking a question (for answer generation)
- OpenAI doesn't store your data for training by default (as of their policy)

## 🛠️ Troubleshooting

### "Failed to save memory" error
- Check that your API key is correct in `config.ts`
- Verify you have an active OpenAI account with credits
- Check your internet connection

### App won't build
- Clean build: `cd ios && xcodebuild clean && cd ..`
- Reinstall pods: `cd ios && LANG=en_US.UTF-8 bundle exec pod install && cd ..`
- Clear Metro cache: `npm start -- --reset-cache`

### No results when searching
- Make sure you have saved memories first
- The app needs memories with embeddings (saved after setup)
- Try more specific questions

## 🚀 Future Enhancements

Potential features to add:
- Voice recording and transcription
- Photo attachments with image analysis
- Categories and tags
- Export/import memories
- On-device embeddings (for privacy)
- Offline mode with local LLM

## 📄 License

MIT

