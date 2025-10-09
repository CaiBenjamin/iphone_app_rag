import React, {useState} from 'react';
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
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  generateEmbedding,
  findRelevantMemories,
  generateAnswer,
  detectConflictingMemories,
  Memory,
} from './ragService';

function App() {
  const [activeTab, setActiveTab] = useState<'record' | 'ask'>('record');
  const [recordText, setRecordText] = useState('');
  const [queryText, setQueryText] = useState('');
  const [memories, setMemories] = useState<Memory[]>([]);
  const [searchResults, setSearchResults] = useState<Memory[]>([]);
  const [aiAnswer, setAiAnswer] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);

  // Load memories on mount
  React.useEffect(() => {
    loadMemories();
  }, []);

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

  const saveMemory = async () => {
    if (!recordText.trim()) return;

    setIsLoading(true);
    try {
      // Generate embedding for the memory
      const embedding = await generateEmbedding(recordText.trim());

      // Check for conflicting memories
      const conflicts = await detectConflictingMemories(
        recordText.trim(),
        embedding,
        memories,
      );

      const newMemory: Memory = {
        id: Date.now().toString(),
        text: recordText.trim(),
        timestamp: Date.now(),
        embedding,
      };

      let updatedMemories: Memory[];

      if (conflicts.length > 0) {
        // Show alert about conflicts
        Alert.alert(
          'Conflicting Memories Detected',
          `This memory seems similar to ${conflicts.length} existing ${
            conflicts.length === 1 ? 'memory' : 'memories'
          }. The older ${
            conflicts.length === 1 ? 'memory' : 'memories'
          } will be removed to keep your information up to date.`,
          [
            {
              text: 'Keep Both',
              style: 'cancel',
              onPress: () => {
                // Keep all memories
                updatedMemories = [newMemory, ...memories];
                finalizeMemorySave(updatedMemories);
              },
            },
            {
              text: 'Replace Old',
              onPress: () => {
                // Remove conflicting memories
                const conflictIds = new Set(conflicts.map(c => c.id));
                updatedMemories = [
                  newMemory,
                  ...memories.filter(m => !conflictIds.has(m.id)),
                ];
                finalizeMemorySave(updatedMemories);
              },
            },
          ],
        );
      } else {
        updatedMemories = [newMemory, ...memories];
        await finalizeMemorySave(updatedMemories);
      }
    } catch (error) {
      console.error('Error saving memory:', error);
      Alert.alert(
        'Error',
        'Failed to save memory. Check your API key in config.ts',
      );
      setIsLoading(false);
    }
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

  const searchMemories = async () => {
    if (!queryText.trim()) {
      setSearchResults([]);
      setAiAnswer('');
      return;
    }

    setIsLoading(true);
    try {
      // Generate embedding for the query
      const queryEmbedding = await generateEmbedding(queryText.trim());

      // Find relevant memories using semantic search
      const relevant = findRelevantMemories(
        queryText.trim(),
        queryEmbedding,
        memories,
      );

      setSearchResults(relevant);

      // Generate natural language answer
      if (relevant.length > 0) {
        const answer = await generateAnswer(queryText.trim(), relevant);
        setAiAnswer(answer);
      } else {
        setAiAnswer(
          "I couldn't find any relevant memories for your question. Try recording some memories first!",
        );
      }
    } catch (error) {
      console.error('Error searching memories:', error);
      Alert.alert('Error', 'Failed to search. Check your API key in config.ts');
    } finally {
      setIsLoading(false);
    }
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
            <TouchableOpacity
              style={[styles.button, isLoading && styles.buttonDisabled]}
              onPress={saveMemory}
              disabled={isLoading}>
              {isLoading ? (
                <ActivityIndicator color="white" />
              ) : (
                <Text style={styles.buttonText}>Save Memory</Text>
              )}
            </TouchableOpacity>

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
            <Text style={styles.subtitle}>What do you want to find?</Text>
            <TextInput
              style={styles.textInput}
              placeholder="e.g., where is the sous vide?"
              value={queryText}
              onChangeText={setQueryText}
              multiline
              numberOfLines={2}
              textAlignVertical="top"
            />
            <TouchableOpacity
              style={[styles.button, isLoading && styles.buttonDisabled]}
              onPress={searchMemories}
              disabled={isLoading}>
              {isLoading ? (
                <ActivityIndicator color="white" />
              ) : (
                <Text style={styles.buttonText}>Search</Text>
              )}
            </TouchableOpacity>

            {/* AI Answer */}
            {aiAnswer && (
              <View style={styles.answerCard}>
                <Text style={styles.answerLabel}>AI Answer:</Text>
                <Text style={styles.answerText}>{aiAnswer}</Text>
              </View>
            )}

            {/* Search results */}
            <Text style={styles.sectionTitle}>Related Memories</Text>
            <ScrollView style={styles.memoriesList}>
              {searchResults.length === 0 ? (
                <Text style={styles.emptyText}>
                  {queryText ? 'No matching memories found' : 'Enter a query above'}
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
  answerCard: {
    backgroundColor: '#E8F5E9',
    padding: 15,
    borderRadius: 10,
    marginBottom: 15,
    borderWidth: 1,
    borderColor: '#4CAF50',
  },
  answerLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2E7D32',
    marginBottom: 5,
  },
  answerText: {
    fontSize: 15,
    color: '#1B5E20',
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
