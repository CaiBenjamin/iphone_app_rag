import React, {useState, useEffect, useRef} from 'react';
import {
  SafeAreaView,
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
  PermissionsAndroid,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Voice from '@react-native-voice/voice';
import {
  generateEmbedding,
  findRelevantMemories,
  generateAnswer,
  performKeywordSearch,
  Memory,
} from './ragService';

function App() {
  const [activeTab, setActiveTab] = useState<'record' | 'ask'>('record');
  const [recordText, setRecordText] = useState('');
  const [queryText, setQueryText] = useState('');
  const [lastAskedQuestion, setLastAskedQuestion] = useState<string>('');
  const [memories, setMemories] = useState<Memory[]>([]);
  const memoriesRef = useRef<Memory[]>([]);
  const [searchResults, setSearchResults] = useState<Memory[]>([]);
  const [aiAnswer, setAiAnswer] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const activeTabRef = useRef<'record' | 'ask'>('record');
  const speechResultRef = useRef<string>('');

  // Update ref whenever activeTab changes
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  // Load memories on mount
  useEffect(() => {
    loadMemories();
    setupVoice();
    return () => {
      Voice.destroy().then(Voice.removeAllListeners);
    };
  }, []);

  // Keep a ref with the latest memories to avoid stale closures in voice callbacks
  useEffect(() => {
    memoriesRef.current = memories;
  }, [memories]);

  const setupVoice = () => {
    Voice.onSpeechStart = () => {
      setIsRecording(true);
      speechResultRef.current = '';
    };
    
    Voice.onSpeechResults = (e: any) => {
      // Update text field in real-time as user speaks
      if (e.value && e.value[0]) {
        const transcribedText = e.value[0];
        speechResultRef.current = transcribedText;
        
        // Update the text field based on current tab
        if (activeTabRef.current === 'record') {
          setRecordText(transcribedText);
        } else {
          setQueryText(transcribedText);
        }
      }
    };
    
    Voice.onSpeechEnd = () => {
      setIsRecording(false);
      // Now trigger the save/search action with final result
      const transcribedText = speechResultRef.current;
      if (transcribedText) {
        // Use ref to get current tab value
        if (activeTabRef.current === 'record') {
          // Automatically save the memory
          setTimeout(() => {
            saveMemoryFromText(transcribedText);
          }, 100);
        } else {
          // Automatically search
          setTimeout(() => {
            searchMemoriesFromText(transcribedText);
          }, 100);
        }
      }
    };
    
    Voice.onSpeechError = (e: any) => {
      console.error('Speech error:', e);
      setIsRecording(false);
      speechResultRef.current = '';
    };
  };

  const requestMicrophonePermission = async () => {
    if (Platform.OS === 'android') {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
          {
            title: 'Microphone Permission',
            message: 'This app needs access to your microphone to record voice memories',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'OK',
          },
        );
        return granted === PermissionsAndroid.RESULTS.GRANTED;
      } catch (err) {
        console.error('Permission error:', err);
        return false;
      }
    }
    return true;
  };

  const startVoiceRecording = async () => {
    try {
      const hasPermission = await requestMicrophonePermission();
      if (!hasPermission) {
        Alert.alert('Permission Denied', 'Microphone access is required to record voice');
        return;
      }
      
      await Voice.start('en-US');
      setIsRecording(true);
    } catch (e) {
      console.error('Voice start error:', e);
      Alert.alert('Error', 'Failed to start voice recording');
    }
  };

  const stopVoiceRecording = async () => {
    try {
      await Voice.stop();
      setIsRecording(false);
    } catch (e) {
      console.error('Voice stop error:', e);
    }
  };

  const loadMemories = async () => {
    try {
      const stored = await AsyncStorage.getItem('memories');
      if (stored) {
        setMemories(JSON.parse(stored));
      }
    } catch (error) {
      console.error('Error loading memories:', error);
    }
  };

  const saveMemoryFromText = async (text: string) => {
    if (!text.trim()) return;

    setIsLoading(true);
    try {
      // Generate embedding for the memory
      const embedding = await generateEmbedding(text.trim());

      const newMemory: Memory = {
        id: Date.now().toString(),
        text: text.trim(),
        timestamp: Date.now(),
        embedding,
      };

      // Add the new memory to the latest list (use ref to avoid stale state)
      const updatedMemories = [newMemory, ...memoriesRef.current];
      await finalizeMemorySave(updatedMemories);
    } catch (error) {
      console.error('Error saving memory:', error);
      Alert.alert(
        'Error',
        'Failed to save memory. Check your API key in config.ts',
      );
      setIsLoading(false);
    }
  };

  const saveMemory = async () => {
    await saveMemoryFromText(recordText);
  };

  const finalizeMemorySave = async (updatedMemories: Memory[]) => {
    try {
      setMemories(updatedMemories);
      await AsyncStorage.setItem('memories', JSON.stringify(updatedMemories));
      setRecordText('');
      // Memory saved successfully - no popup needed
    } catch (error) {
      console.error('Error saving memory:', error);
      Alert.alert('Error', 'Failed to save memory.');
    } finally {
      setIsLoading(false);
    }
  };

  const deleteMemory = async (memoryId: string) => {
    Alert.alert(
      'Delete Memory',
      'Are you sure you want to delete this memory?',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const updatedMemories = memories.filter(m => m.id !== memoryId);
            setMemories(updatedMemories);
            await AsyncStorage.setItem(
              'memories',
              JSON.stringify(updatedMemories),
            );
          },
        },
      ],
    );
  };

  const searchMemoriesFromText = async (text: string) => {
    if (!text.trim()) {
      setSearchResults([]);
      setAiAnswer('');
      setLastAskedQuestion('');
      return;
    }

    setIsLoading(true);
    // Store the question and clear the input immediately for better UX
    setLastAskedQuestion(text.trim());
    setQueryText('');
    
    console.log(`🆘 EMERGENCY SEARCH STARTING`);
    console.log(`Query: "${text.trim()}"`);
    console.log(`Total memories: ${memoriesRef.current.length}`);
    
    // EMERGENCY: Super simple search that MUST work
    const query = text.trim().toLowerCase();
    const queryWords = query.split(' ').filter(word => word.length > 2);
    console.log(`Query words: ${queryWords.join(', ')}`);
    
    const matches = [];
    
    const currentMemories = memoriesRef.current;
    for (let i = 0; i < currentMemories.length; i++) {
      const memory = currentMemories[i];
      const memoryText = memory.text.toLowerCase();
      console.log(`Checking memory ${i + 1}: "${memory.text}"`);
      
      let found = false;
      for (const word of queryWords) {
        if (memoryText.includes(word)) {
          console.log(`✅ FOUND "${word}" in "${memory.text}"`);
          found = true;
          break;
        }
      }
      
      if (found) {
        matches.push(memory);
        console.log(`Added to matches: "${memory.text}"`);
      }
    }
    
    console.log(`🎯 Total matches found: ${matches.length}`);
    setSearchResults(matches);
    
    try {
      if (matches.length > 0) {
        const answer = await generateAnswer(text.trim(), matches);
        setAiAnswer(answer);
      } else {
        setAiAnswer(
          "I couldn't find any relevant memories for your question. Try recording some memories first!",
        );
      }
    } catch (error) {
      console.error('Error generating answer:', error);
      if (matches.length > 0) {
        setAiAnswer(`Found this memory: ${matches[0].text}`);
      } else {
        setAiAnswer('Search completed but no matches found.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const searchMemories = async () => {
    await searchMemoriesFromText(queryText);
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Memory App</Text>
      </View>

      {/* Tab Bar */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'record' && styles.activeTab]}
          onPress={() => setActiveTab('record')}>
          <Text
            style={[
              styles.tabText,
              activeTab === 'record' && styles.activeTabText,
            ]}>
            Record
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'ask' && styles.activeTab]}
          onPress={() => setActiveTab('ask')}>
          <Text
            style={[
              styles.tabText,
              activeTab === 'ask' && styles.activeTabText,
            ]}>
            Ask
          </Text>
        </TouchableOpacity>
      </View>

      {/* Content */}
      <KeyboardAvoidingView
        style={styles.content}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        {activeTab === 'record' ? (
          <View style={styles.tabContent}>
            <Text style={styles.subtitle}>What do you want to remember?</Text>
            <TextInput
              style={styles.textInput}
              placeholder="e.g., I left the sous vide in the second cabinet in the kitchen"
              value={recordText}
              onChangeText={setRecordText}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
            />
            
            {/* Voice Recording Button */}
            <TouchableOpacity
              style={[styles.micButton, isRecording && styles.micButtonActive]}
              onPress={isRecording ? stopVoiceRecording : startVoiceRecording}>
              <Text style={styles.micButtonText}>
                {isRecording ? '🎤 Recording... (Tap to stop)' : '🎤 Press to speak'}
              </Text>
            </TouchableOpacity>

            {isLoading && (
              <View style={styles.loadingContainer}>
                <ActivityIndicator color="#007AFF" />
                <Text style={styles.loadingText}>Saving memory...</Text>
              </View>
            )}

            {/* Show recent memories */}
            <Text style={styles.sectionTitle}>Recent Memories</Text>
            <ScrollView style={styles.memoriesList}>
              {memories.length === 0 ? (
                <Text style={styles.emptyText}>No memories yet</Text>
              ) : (
                memories.map(memory => (
                  <View key={memory.id} style={styles.memoryCard}>
                    <Text style={styles.memoryText}>{memory.text}</Text>
                    <View style={styles.memoryFooter}>
                      <Text style={styles.memoryDate}>
                        {new Date(memory.timestamp).toLocaleDateString()}
                      </Text>
                      <TouchableOpacity
                        onPress={() => deleteMemory(memory.id)}
                        style={styles.deleteButton}>
                        <Text style={styles.deleteButtonText}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        ) : (
          <View style={styles.tabContent}>
            <Text style={styles.subtitle}>
              {lastAskedQuestion ? 'Ask another question' : 'What do you want to find?'}
            </Text>
            <TextInput
              style={styles.textInput}
              placeholder="e.g., where is the sous vide?"
              value={queryText}
              onChangeText={setQueryText}
              multiline
              numberOfLines={2}
              textAlignVertical="top"
            />
            
            {/* Voice Recording Button */}
            <TouchableOpacity
              style={[styles.micButton, isRecording && styles.micButtonActive]}
              onPress={isRecording ? stopVoiceRecording : startVoiceRecording}>
              <Text style={styles.micButtonText}>
                {isRecording ? '🎤 Recording... (Tap to stop)' : '🎤 Press to speak'}
              </Text>
            </TouchableOpacity>

            {isLoading && (
              <View style={styles.loadingContainer}>
                <ActivityIndicator color="#007AFF" />
                <Text style={styles.loadingText}>Searching...</Text>
              </View>
            )}

            {/* Conversational Q&A Display */}
            {lastAskedQuestion && (
              <View style={styles.conversationContainer}>
                {/* User's Question */}
                <View style={styles.userQuestionBubble}>
                  <Text style={styles.questionLabel}>You asked:</Text>
                  <Text style={styles.userQuestionText}>{lastAskedQuestion}</Text>
                </View>

                {/* AI Answer */}
                {aiAnswer && (
                  <View style={styles.answerCard}>
                    <Text style={styles.answerLabel}>Answer:</Text>
                    <Text style={styles.answerText}>{aiAnswer}</Text>
                  </View>
                )}
              </View>
            )}

            {/* Search results */}
            <Text style={styles.sectionTitle}>Related Memories</Text>
            <ScrollView style={styles.memoriesList}>
              {searchResults.length === 0 ? (
                <Text style={styles.emptyText}>
                  {lastAskedQuestion ? 'No matching memories found' : 'Enter a query above'}
                </Text>
              ) : (
                searchResults.map(memory => (
                  <View key={memory.id} style={styles.memoryCard}>
                    <Text style={styles.memoryText}>{memory.text}</Text>
                    <Text style={styles.memoryDate}>
                      {new Date(memory.timestamp).toLocaleDateString()}
                    </Text>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  header: {
    backgroundColor: '#007AFF',
    padding: 20,
    alignItems: 'center',
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: 'white',
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  tab: {
    flex: 1,
    paddingVertical: 15,
    alignItems: 'center',
  },
  activeTab: {
    borderBottomWidth: 3,
    borderBottomColor: '#007AFF',
  },
  tabText: {
    fontSize: 16,
    color: '#666',
  },
  activeTabText: {
    color: '#007AFF',
    fontWeight: '600',
  },
  content: {
    flex: 1,
  },
  tabContent: {
    flex: 1,
    padding: 20,
  },
  subtitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 15,
    color: '#333',
  },
  textInput: {
    backgroundColor: 'white',
    borderRadius: 10,
    padding: 15,
    fontSize: 16,
    borderWidth: 1,
    borderColor: '#ddd',
    minHeight: 100,
    marginBottom: 15,
  },
  button: {
    backgroundColor: '#007AFF',
    padding: 15,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 20,
  },
  buttonDisabled: {
    backgroundColor: '#999',
  },
  buttonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  micButton: {
    backgroundColor: '#34C759',
    padding: 15,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 15,
    borderWidth: 2,
    borderColor: '#34C759',
  },
  micButtonActive: {
    backgroundColor: '#FF3B30',
    borderColor: '#FF3B30',
  },
  micButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  loadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 15,
    marginBottom: 15,
  },
  loadingText: {
    marginLeft: 10,
    fontSize: 16,
    color: '#007AFF',
  },
  conversationContainer: {
    marginBottom: 20,
  },
  userQuestionBubble: {
    backgroundColor: '#007AFF',
    padding: 15,
    borderRadius: 18,
    borderBottomRightRadius: 4,
    marginBottom: 12,
    alignSelf: 'flex-end',
    maxWidth: '85%',
  },
  questionLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.8)',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  userQuestionText: {
    fontSize: 16,
    color: 'white',
    lineHeight: 22,
  },
  answerCard: {
    backgroundColor: '#F0F0F0',
    padding: 15,
    borderRadius: 18,
    borderBottomLeftRadius: 4,
    marginBottom: 15,
    alignSelf: 'flex-start',
    maxWidth: '85%',
  },
  answerLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#666',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  answerText: {
    fontSize: 16,
    color: '#333',
    lineHeight: 22,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 10,
    color: '#333',
  },
  memoriesList: {
    flex: 1,
  },
  memoryCard: {
    backgroundColor: 'white',
    padding: 15,
    borderRadius: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  memoryText: {
    fontSize: 15,
    color: '#333',
    marginBottom: 8,
  },
  memoryFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  memoryDate: {
    fontSize: 12,
    color: '#999',
  },
  deleteButton: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    backgroundColor: '#ffebee',
    borderRadius: 5,
  },
  deleteButtonText: {
    fontSize: 12,
    color: '#c62828',
    fontWeight: '600',
  },
  emptyText: {
    fontSize: 14,
    color: '#999',
    textAlign: 'center',
    marginTop: 20,
  },
});

export default App;
