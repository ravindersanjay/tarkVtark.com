import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { toast } from 'react-toastify';
import { generateUniqueId, deepCopy, normalizeUrl, searchDebateThread, hasDescendantMatch } from './utils/helpers.js';
import { topicsAPI, questionsAPI, repliesAPI, filesAPI, aiAPI } from './services/apiService.js';
import { useAuth } from './contexts/AuthContext.jsx';
import Card from './components/Card.jsx';
import RichTextInput from './components/RichTextInput.jsx';
import './styles/app.css';

// ---------------------------------------------------------------------
// Logging control – disable console spam in production
// ---------------------------------------------------------------------
const DEBUG = process.env.NODE_ENV !== 'production';
if (!DEBUG) {
  const noop = () => {};
  ['log', 'info', 'warn', 'error', 'debug', 'count', 'countReset', 'group', 'groupEnd'].forEach(m => {
    console[m] = noop;
  });
}

/**
 * =====================================================================
 * App Component - Main Debate Board Application
 * =====================================================================
 *
 * This is the core component of the debate application. It manages a two-column
 * debate system where questions and replies alternate between left and right sides.
 *
 * CORE CONCEPTS:
 * --------------
 * 1. Two-Column Layout: Questions start on one side (left/right), replies appear on opposite side
 * 2. Parent-Child Pairing: When a post gets a reply, they appear adjacent in the same row
 * 3. Reply Duplication: When a reply gets sub-replied, the parent reply is duplicated in a new row
 * 4. Arrow Indicators: Visual arrows (→ or ←) show the flow from question to answer
 *
 * DATA STRUCTURE:
 * ---------------
 * - debateData: { topic: string, questions: Question[] }
 * - Question: {
 *     id: string,           // Internal unique ID
 *     text: string,         // Question content
 *     tag: string,          // Category tag
 *     side: 'left'|'right', // Which column to display in
 *     author: string,       // Who posted it
 *     timestamp: string,    // When it was posted
 *     replies: Reply[],     // Array of replies to this question
 *     votes: {up, down},    // Vote counts
 *     uniqueId: string      // Human-readable sharing ID
 *   }
 * - Reply: Same structure as Question (replies can have replies - nested structure)
 *
 * STORAGE:
 * --------
 * All debate data is persisted to the backend database via API.
 * User authentication managed via Google OAuth and JWT tokens.
 */

/**
 * Find a post (question or reply) by its ID
 *
 * This function searches through the entire debate tree to find a specific post.
 * It first checks top-level questions, then recursively searches through all replies.
 *
 * @param {string} id - The ID to search for
 * @param {Array} questions - Array of question objects to search in
 * @returns {object|null} - The found post object, or null if not found
 */
const findPostById = (id, questions) => {
  // First, check if it's a top-level question
  const q = Array.isArray(questions) && questions.find(x => x.id === id);
  if (q) return q;

  // Not found at top level, search recursively through all replies
  return findReplyById(id, questions);
};

/**
 * Recursively search through nested replies to find a post by ID
 *
 * This is a depth-first search that traverses the entire reply tree.
 * Each question can have replies, and each reply can have its own replies (nested structure).
 *
 * @param {string} id - The ID to search for
 * @param {Array} arr - Array of posts (questions or replies) to search
 * @returns {object|null} - The found post, or null if not found
 */
const findReplyById = (id, arr) => {
  if (!Array.isArray(arr)) return null;

  // Iterate through each post in the array
  for (const r of arr) {
    // Check if this is the post we're looking for
    if (r.id === id) return r;

    // If this post has replies, search them recursively
    if (Array.isArray(r.replies) && r.replies.length > 0) {
      const found = findReplyById(id, r.replies);
      if (found) return found;
    }
  }
  return null;
};

const rankReplySiblings = (replies) => {
  const scoredReplies = replies.filter(reply => Number.isInteger(reply.qualityScore));
  return replies.map(reply => ({
    ...reply,
    qualityRank: Number.isInteger(reply.qualityScore)
      ? 1 + scoredReplies.filter(sibling => sibling.qualityScore > reply.qualityScore).length
      : null
  }));
};

const findNodePath = (nodes, targetId, path = []) => {
  for (const node of nodes) {
    const nodePath = [...path, node];
    if (node.id === targetId) return nodePath;
    const replyPath = findNodePath(node.replies || [], targetId, nodePath);
    if (replyPath) return replyPath;
  }
  return null;
};

// =====================================================================
// UTILS
// =====================================================================

const normalizeTopicString = (str) => {
  if (!str) return '';
  // Normalize Unicode (NFC vs NFD), convert to lowercase, and collapse multiple spaces
  return str.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
};

const findTopicForDebate = (topics, topic) => topics
  .filter(candidate => normalizeTopicString(candidate.topic) === normalizeTopicString(topic))
  .sort((a, b) => Number(b.questionCount || 0) - Number(a.questionCount || 0))[0];

/**
 * Find a post by its uniqueId in a tree of questions and replies
 * Performs a deep recursive search
es through the entire debate tree to find a specific post by uniqueId.
 * It first checks top-level questions, then recursively searches through all replies.
 *
 * @param {string} uniqueId - The uniqueId to search for
 * @param {Array} questions - Array of question objects to search in
 * @returns {object|null} - The found post object, or null if not found
 */
const findPostByUniqueId = (uniqueId, questions) => {
  if (!Array.isArray(questions)) return null;

  // First, check top-level questions
  const q = questions.find(x => x.uniqueId === uniqueId);
  if (q) return q;

  // Not found at top level, search recursively through all replies
  return findReplyByUniqueId(uniqueId, questions);
};

/**
 * Recursively search through nested replies to find a post by uniqueId
 *
 * This is a depth-first search that traverses the entire reply tree.
 * Each question can have replies, and each reply can have its own replies (nested structure).
 *
 * @param {string} uniqueId - The uniqueId to search for
 * @param {Array} arr - Array of posts (questions or replies) to search
 * @returns {object|null} - The found post, or null if not found
 */
const findReplyByUniqueId = (uniqueId, arr) => {
  if (!Array.isArray(arr)) return null;

  // Iterate through each post in the array
  for (const r of arr) {
    // Check if this is the post we're looking for
    if (r.uniqueId === uniqueId) return r;

    // If this post has replies, search them recursively
    if (Array.isArray(r.replies) && r.replies.length > 0) {
      const found = findReplyByUniqueId(uniqueId, r.replies);
      if (found) return found;
    }
  }
  return null;
};

/**
 * Find the chain of parent reply IDs leading to a specific uniqueId
 *
 * This function builds a path from the top-level question down to the target reply.
 * The path includes all parent reply IDs that need to be expanded to show the target.
 *
 * @param {string} uniqueId - The uniqueId to find the path for
 * @param {Array} questions - Array of question objects to search in
 * @returns {Array} - Array of post IDs in the chain (from question to target)
 */
const findReplyChainPath = (uniqueId, questions) => {
  if (!Array.isArray(questions)) return [];

  // First check if it's a top-level question
  const q = questions.find(x => x.uniqueId === uniqueId);
  if (q) return [q.id];

  // Search recursively through replies
  return findReplyChainPathRecursive(uniqueId, questions, []);
};

/**
 * Recursive helper to find the reply chain path
 *
 * @param {string} uniqueId - The uniqueId to find
 * @param {Array} arr - Array of posts to search
 * @param {Array} currentPath - Current path of parent IDs
 * @returns {Array} - Path to the target uniqueId, or empty array if not found
 */
const findReplyChainPathRecursive = (uniqueId, arr, currentPath) => {
  if (!Array.isArray(arr)) return [];

  for (const r of arr) {
    // Check if this is the target
    if (r.uniqueId === uniqueId) {
      return [...currentPath, r.id];
    }

    // Search in replies
    if (Array.isArray(r.replies) && r.replies.length > 0) {
      const foundPath = findReplyChainPathRecursive(uniqueId, r.replies, [...currentPath, r.id]);
      if (foundPath.length > 0) {
        return foundPath;
      }
    }
  }

  return [];
};

/**
 * Build a searchable text string from a post for filtering
 *
 * Combines all the metadata and content into a single lowercase string
 * so we can do simple text filtering with a single .includes() call.
 *
 * @param {object} item - The question or reply object
 * @param {boolean} isQuestion - True if this is a question, false if reply
 * @returns {string} - Lowercase searchable text combining all fields
 */
const getLeftText = (item, isQuestion) => {
  // Build metadata string differently for questions vs replies
  const meta = isQuestion
    ? `Question • ${item.author || ''} • ${item.timestamp || ''} • ${item.uniqueId} • ${item.replies?.length || 0} Replies [${item.tag || ''}]`
    : `${item.author || ''} replied • ${item.timestamp || ''} • ${item.uniqueId} • ${item.replies?.length || 0} Replies`;

  // Combine metadata and content, convert to lowercase for case-insensitive search
  return (meta + ' ' + (item.text || '')).toLowerCase();
};


const App = ({ topic, timestamp, debateView = 'face-to-face' }) => {
  // =====================================================================
  // AUTHENTICATION
  // =====================================================================

  const { user, isAuthenticated, showLoginModal } = useAuth();

  // =====================================================================
  // STATE MANAGEMENT
  // =====================================================================

  /**
   * Main debate data state
   * Will be loaded from backend API instead of localStorage
   * Structure: { topic: string, questions: Question[] }
   */
  const [debateData, setDebateData] = useState({
    topic: topic || 'Sanatan vs Islam',
    questions: []
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isPolling, setIsPolling] = useState(false);
  const [aiStatus, setAiStatus] = useState({ status: 'checking' });
  const debateLoadRequestId = useRef(0);
  const activeDebateLoadRef = useRef(null);
  const pendingDebateLoadRef = useRef(false);
  const loadDebateDataRef = useRef(null);
  const lastLoadedDebateRef = useRef({
    topic: normalizeTopicString(topic),
    questions: []
  });

  useEffect(() => {
    lastLoadedDebateRef.current = {
      topic: normalizeTopicString(debateData.topic),
      questions: debateData.questions
    };
  }, [debateData]);

  // Form inputs for adding a new question
  const [newTag, setNewTag] = useState('');           // Category tag input (single tag being typed)
  const [newTags, setNewTags] = useState([]);         // Array of tags for multi-tag support
  const [newQuestionText, setNewQuestionText] = useState(''); // Question text
  const [newQuestionSide, setNewQuestionSide] = useState(''); // Which side (left/right)
  const [isSubmittingQuestion, setIsSubmittingQuestion] = useState(false);
  const [newQuestionFiles, setNewQuestionFiles] = useState([]); // Evidence files for new question
  const [newQuestionUrls, setNewQuestionUrls] = useState([]); // Evidence URLs for new question
  const [newQuestionUrlInput, setNewQuestionUrlInput] = useState(''); // URL input field

  // Search/filter state
  const [filterTag, setFilterTag] = useState(''); // Filter posts by tag/text

  // Reply form management
  const [drafts, setDrafts] = useState({});    // Draft text for each reply form (keyed by post ID)
  const [openForms, setOpenForms] = useState({}); // Track which reply forms are open (keyed by post ID)
  const [submittingReplies, setSubmittingReplies] = useState({}); // Submission state per reply form
  const [evidenceFiles, setEvidenceFiles] = useState({}); // Evidence files for each reply form
  const [evidenceUrls, setEvidenceUrls] = useState({}); // Evidence URLs for each reply form

  useEffect(() => {
    let active = true;
    const refreshAiStatus = async () => {
      try {
        const status = await aiAPI.getStatus();
        if (active) setAiStatus(status);
      } catch (statusError) {
        console.warn('Could not fetch AI validation status:', statusError.message);
        if (active) setAiStatus({ status: 'unavailable' });
      }
    };

    refreshAiStatus();
    const intervalId = window.setInterval(refreshAiStatus, 30000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, []);

  // UI feedback state
  const [copied, setCopied] = useState({});    // Track which uniqueIds were recently copied
  const [expandedQuestions, setExpandedQuestions] = useState({}); // Track which questions/replies are expanded
  const [selectedRepliesNodeId, setSelectedRepliesNodeId] = useState(null);
  const toggleReplies = (nodeId, currentlyExpanded = false) => {
    setExpandedQuestions(prev => {
      const current = prev[nodeId] !== undefined ? prev[nodeId] : currentlyExpanded;
      return {
        ...prev,
        [nodeId]: !current
      };
    });
  };

  /**
   * Determine whether a node's replies should be expanded
   * Respects explicit user toggle first; otherwise falls back to search auto-expansion
   *
   * @param {string} nodeId - ID of the question or reply
   * @param {boolean} hasMatchInChildren - Whether search matches exist in its descendant replies
   * @returns {boolean}
   */
  const isNodeExpanded = (nodeId, hasMatchInChildren = false) => {
    if (expandedQuestions[nodeId] !== undefined) {
      return expandedQuestions[nodeId];
    }
    return hasMatchInChildren;
  };
  const [editingPostIds, setEditingPostIds] = useState({}); // Track which posts are currently being edited

  // Vote tracking (in-memory only, tracks user's current vote on each post)
  const userVotes = useRef({}); // Object: { "postId-username": "up"|"down" }

  // Track the last opened form for auto-focus behavior
  const lastOpenedFormRef = useRef(null);

  // Track the last processed timestamp to prevent jumping back to it on every data refresh
  const lastProcessedTimestampRef = useRef(null);

  /**
   * Parse the topic string to extract left and right labels
   * Example: "Sanatan vs Islam" -> leftLabel="Sanatan", rightLabel="Islam"
   */
  const parts = (topic || '').split(/\s+vs\.?\s+/i);
  const leftLabel = parts[0] ? parts[0].trim() : 'Left';
  const rightLabel = parts[1] ? parts[1].trim() : 'Right';

  // =====================================================================
  // DATA TRANSFORMATION HELPERS
  // =====================================================================

  /**
   * Transform backend question/reply format to frontend format
   * Backend: { votesUp, votesDown, ... }
   * Frontend: { votes: { up, down }, ... }
   */
  const transformBackendToFrontend = (item) => {
    if (!item) return item;

    return {
      ...item,
      votes: {
        up: item.votesUp || 0,
        down: item.votesDown || 0
      },
      // Remove old format to avoid confusion
      votesUp: undefined,
      votesDown: undefined
    };
  };

  /**
   * Recursively transform replies with vote format conversion and evidence
   */
  const transformReplies = (replies) => {
    if (!replies || !Array.isArray(replies)) return [];
    const transformedReplies = replies.map(reply => {
      // Transform evidence from backend format
      const evidence = {
        files: (reply.attachments || []).map(att => ({
          id: att.id,  // Include attachment ID for deletion
          name: att.fileName,
          size: att.fileSize,
          type: att.fileType,
          dataUrl: att.storageUrl  // Use storageUrl from backend
        })),
        urls: (reply.evidenceUrls || []).map(ev => ev.url)
      };

      return {
        ...transformBackendToFrontend(reply),
        evidence,
        replies: transformReplies(reply.replies || [])
      };
    });
    return rankReplySiblings(transformedReplies);
  };

  // =====================================================================
  // SIDE EFFECTS
  // =====================================================================

  /**
   * Helper function to recursively merge replies with evidence from localStorage
   */
  const mergeRepliesWithEvidence = (replies, evidenceMap) => {
    if (!replies) return [];
    return replies.map(r => ({
      ...r,
      evidence: evidenceMap[r.id] || { files: [], urls: [] },
      replies: mergeRepliesWithEvidence(r.replies || [], evidenceMap)
    }));
  };

  /**
   * Callback to track when a card enters or exits edit mode
   * This is used to disable polling while editing to prevent the form from closing
   *
   * @param {string} postId - The ID of the post being edited
   * @param {boolean} isEditing - Whether the post is now in edit mode (true) or not (false)
   */
  const handleEditingChange = useCallback((postId, isEditing) => {
    setEditingPostIds(prev => {
      if (Boolean(prev[postId]) === isEditing) return prev;
      const updated = { ...prev };
      if (isEditing) {
        updated[postId] = true;
      } else {
        delete updated[postId];
      }
      return updated;
    });
  }, []);

  /**
   * Load debate data from backend API
   * Extracted to reusable function for polling
   */
  const loadDebateData = async (isPolling = false) => {
    if (activeDebateLoadRef.current) {
      if (!isPolling && activeDebateLoadRef.current.topic !== topic) {
        pendingDebateLoadRef.current = true;
      }
      return;
    }

    const requestId = ++debateLoadRequestId.current;
    activeDebateLoadRef.current = { requestId, topic };
    try {
      console.log('🔄 Loading debate data for topic:', topic, isPolling ? '(polling)' : '(initial)');
      if (!isPolling) setLoading(true);
      setIsPolling(isPolling);
      setError(null);

      // Get all topics to find the matching one
      console.log('📡 Fetching topics from API...');
      const topics = await topicsAPI.getAll();
      console.log('✅ Topics loaded:', topics.length, 'topics');

      const topicData = findTopicForDebate(topics, topic);

      if (topicData) {
        console.log('📡 Fetching questions for topic:', topicData.id);
        const questions = await questionsAPI.getByTopic(topicData.id);
        console.log('✅ Questions loaded:', questions.length, 'questions');
        if (requestId !== debateLoadRequestId.current) return;

        // Transform backend questions - evidence is now included in API response
        const questionsWithEvidence = questions.map(q => {
          const transformedQuestion = transformBackendToFrontend(q);

          // Evidence comes from database now (attachments and evidenceUrls in API response)
          const evidence = {
            files: (q.attachments || []).map(att => ({
              id: att.id,  // Include attachment ID for deletion
              name: att.fileName,
              size: att.fileSize,
              type: att.fileType,
              dataUrl: att.storageUrl  // Use storageUrl from backend
            })),
            urls: (q.evidenceUrls || []).map(ev => ev.url)
          };

          return {
            ...transformedQuestion,
            evidence,
            replies: transformReplies(q.replies || [])
          };
        });

        const normalizedTopic = normalizeTopicString(topicData.topic);
        const preserveLoadedQuestions = isPolling &&
          questionsWithEvidence.length === 0 &&
          lastLoadedDebateRef.current.topic === normalizedTopic &&
          lastLoadedDebateRef.current.questions.length > 0;

        if (preserveLoadedQuestions) {
          console.warn(`Ignoring empty poll response for "${topicData.topic}" to preserve the currently loaded debate.`);
        } else {
          const nextDebate = {
            topic: topicData.topic,
            questions: questionsWithEvidence
          };
          lastLoadedDebateRef.current = {
            topic: normalizedTopic,
            questions: questionsWithEvidence
          };
          setDebateData(nextDebate);
        }
        console.log('✅ Debate data loaded successfully');
      } else {
        // Topic not found in database
        console.warn('⚠️ Topic not found:', topic);
        if (requestId !== debateLoadRequestId.current) return;
        if (!isPolling) {
          setDebateData({
            topic: topic || 'Sanatan vs Islam',
            questions: []
          });
          lastLoadedDebateRef.current = {
            topic: normalizeTopicString(topic),
            questions: []
          };
        }
        setError(`Topic "${topic}" not found in database. Available topics: ${topics.map(t => t.topic).join(', ')}`);
      }
    } catch (err) {
      console.error('❌ Failed to load debate data:', err);
      console.error('Error details:', {
        message: err.message,
        stack: err.stack,
        response: err.response
      });
      if (requestId !== debateLoadRequestId.current) return;
      setError(`Failed to load debate. Error: ${err.message}. Please make sure the backend is running on http://localhost:8080`);
      if (!isPolling) {
        setDebateData({
          topic: topic || 'Sanatan vs Islam',
          questions: []
        });
        lastLoadedDebateRef.current = {
          topic: normalizeTopicString(topic),
          questions: []
        };
      }
    } finally {
      if (activeDebateLoadRef.current?.requestId === requestId) {
        activeDebateLoadRef.current = null;
        if (!isPolling) setLoading(false);
        setIsPolling(false);
        if (pendingDebateLoadRef.current) {
          pendingDebateLoadRef.current = false;
          Promise.resolve().then(() => loadDebateDataRef.current?.());
        }
      }
    }
  };
  loadDebateDataRef.current = loadDebateData;

  /**
   * Load debate data from backend API when component mounts
   */
  useEffect(() => {
    loadDebateData();
  }, [topic]);

  // Reset expansion overrides when search keyword or tag changes
  useEffect(() => {
    setExpandedQuestions({});
  }, [filterTag]);

  /**
   * Scroll to and highlight post when uniqueId is provided in URL
   * Also expands the reply chain to show nested replies
   */
  useEffect(() => {
    if (!timestamp || !debateData.questions.length) return;

    // Only process a timestamp once to avoid jumping back after adding new questions
    if (lastProcessedTimestampRef.current === timestamp) return;

    console.log('🔍 Looking for post with uniqueId:', timestamp);
    console.log('📋 Available questions:', debateData.questions.length);

    // Find the post by uniqueId
    const post = findPostByUniqueId(timestamp, debateData.questions);
    console.log('✅ Found post:', post);

    if (post) {
      // Find the reply chain path to expand all parent replies
      const chainPath = findReplyChainPath(timestamp, debateData.questions);
      console.log('🔗 Reply chain path:', chainPath);

      // Mark as processed immediately so we don't process it again
      lastProcessedTimestampRef.current = timestamp;

      // Collapse all questions and expand only the relevant ones in a single update
      if (chainPath.length > 0) {
        // We only need to expand the top-level question that contains this post
        const topLevelQuestionId = chainPath[0];
        console.log('📂 Expanding question:', topLevelQuestionId);

        // Create new state with only the target question expanded
        const chainExpanded = {};
        chainPath.forEach(id => { chainExpanded[id] = true; });
        setExpandedQuestions(chainExpanded);

        // Wait a moment for DOM to update after expanding, then scroll
        setTimeout(() => {
          const el = document.querySelector(`[data-uniqueid="${timestamp}"]`);
          console.log('🎯 Found element:', el);
          if (el) {
            // Scroll smoothly to the element
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });

            // Temporarily highlight the element for 10 seconds
            el.classList.add('highlight-reply');
            setTimeout(() => el.classList.remove('highlight-reply'), 10000);
          }
        }, 300);
      }
    } else {
      console.log('❌ Post not found with uniqueId:', timestamp);
    }
  }, [timestamp, debateData.questions]);

  /**
   * Poll for new data every 15 seconds to show real-time updates
   * This allows users to see posts from other users without manual refresh
   */
  useEffect(() => {
    // Don't poll if any post is being edited
    if (Object.keys(editingPostIds).length > 0) {
      return;
    }

    const pollInterval = setInterval(() => {
      loadDebateData(true);
    }, 15000); // Poll every 15 seconds

    return () => clearInterval(pollInterval);
  }, [topic, editingPostIds]);

  /**
   * Auto-focus the textarea when a reply form is opened
   * This improves UX by allowing users to immediately start typing
   */
  useEffect(() => {
    const id = lastOpenedFormRef.current;
    if (!id) return;

    // Small timeout to ensure DOM has updated
    setTimeout(() => {
      const form = document.getElementById(`replyform-${id}`);
      if (form) {
        const editor = form.querySelector('[contenteditable="true"]');
        if (editor) {
          editor.focus();
          // Move the caret to the end of any existing draft text.
          const selection = window.getSelection();
          if (selection) {
            const range = document.createRange();
            range.selectNodeContents(editor);
            range.collapse(false);
            selection.removeAllRanges();
            selection.addRange(range);
          }
        }
      }
      lastOpenedFormRef.current = null;
    }, 30);
  }, [openForms]);

  // =====================================================================
  // EVENT HANDLERS
  // =====================================================================


  /**
   * Copy a timestamp-based URL to clipboard and show confirmation message
   *
   * @param {string} timestamp - The timestamp of the post
   * @param {string} uniqueId - The uniqueId of the post (fallback)
   */
  const copyUniqueId = (timestamp, uniqueId) => {
    // Generate URL-friendly topic name
    const urlTopic = topic.toLowerCase().replace(/\s+/g, '_');
    // Use timestamp if available, otherwise use uniqueId
    const postIdentifier = timestamp || uniqueId;
    // Generate full URL with post identifier
    const shareUrl = `${window.location.origin}/${urlTopic}/${postIdentifier}`;

    navigator.clipboard.writeText(shareUrl).then(() => {
      // Show "Copied" message
      setCopied(prev => ({ ...prev, [postIdentifier]: true }));

      // Hide message after 2 seconds
      setTimeout(() => {
        setCopied(prev => {
          const np = { ...prev };
          delete np[postIdentifier];
          return np;
        });
      }, 2000);
    }).catch(err => console.error('Failed to copy: ', err));
  };

  /**
   * Toggle a reply form open/closed
   *
   * @param {string} id - The ID of the post whose reply form to toggle
   */
  const toggleForm = (id) => {
    const willOpen = !(openForms[id] || false);
    setOpenForms(prev => ({ ...prev, [id]: willOpen }));

    // Track which form was opened for auto-focus
    if (willOpen) lastOpenedFormRef.current = id;
  };

  /**
   * Add a new top-level question to the debate
   *
   * Validates inputs, creates a new question object, and adds it to the debate data.
   * The question is added to the array and will appear at the bottom of the board.
   * Requires authentication.
   */
  const addNewQuestion = async () => {
    if (isSubmittingQuestion) return;
    // Check authentication first
    if (!isAuthenticated) {
      showLoginModal('post a question');
      return;
    }

    try {
      const text = newQuestionText.trim();
      const tag = newTags.join(',').trim(); // Join multiple tags with comma

      // Validation
      if (!text) return toast.error('Enter question');
      if (!newQuestionSide) return toast.error('Please select a side (left or right) before adding a question');
      setIsSubmittingQuestion(true);

      // Save to backend API first
      const topics = await topicsAPI.getAll();
      const topicData = findTopicForDebate(topics, topic);

      if (!topicData) {
        toast.error(`Topic "${topic}" not found in database. Please create it first.`);
        return;
      }

      const savedQuestion = await questionsAPI.create({
        debateTopic: { id: topicData.id },
        text,
        tag,
        side: newQuestionSide,
        author: user?.email || 'Anonymous',
        uniqueId: generateUniqueId('q')
      });

      // Upload files to backend (instead of converting to base64)
      const uploadedAttachments = [];
      for (const file of newQuestionFiles) {
        try {
          const attachment = await filesAPI.upload(file, savedQuestion.id, null, user?.email || 'Anonymous');
          uploadedAttachments.push(attachment);
        } catch (err) {
          console.error('Failed to upload file:', file.name, err);
          toast.error(`Failed to upload ${file.name}. ${err.message}`);
        }
      }

      // Add evidence URLs to backend
      for (const url of newQuestionUrls) {
        try {
          await filesAPI.addEvidenceUrl(url, savedQuestion.id, null);
        } catch (err) {
          console.error('Failed to add evidence URL:', url, err);
        }
      }

      // Prepare evidence for local display
      const evidence = {
        files: uploadedAttachments.map(att => ({
          name: att.fileName,
          size: att.fileSize,
          type: att.fileType,
          dataUrl: att.storageUrl  // Use storageUrl instead of base64
        })),
        urls: newQuestionUrls
      };

      // Add evidence to the saved question for immediate display
      const questionWithEvidence = {
        ...savedQuestion,
        evidence
      };

      // Add to debate data (local state)
      setDebateData(prev => {
        try {
          const newData = { ...prev, questions: [...(prev.questions || []), questionWithEvidence] };
          return newData;
        } catch (innerErr) {
          console.error('Failed to add question', innerErr);
          toast.error('Failed to add question — check console');
          return prev;
        }
      });

      // Clear form inputs
      setNewQuestionText('');
      setNewTag('');
      setNewTags([]);
      setNewQuestionSide('');
      setNewQuestionFiles([]);
      setNewQuestionUrls([]);
      setNewQuestionUrlInput('');

      if (savedQuestion.aiChecksSkipped) {
        setAiStatus(status => ({ ...status, status: 'unavailable' }));
        toast.info('Question posted without AI checks because the AI service is unavailable.');
      } else if (savedQuestion.text !== text) {
        toast.info('Question added. Spelling and grammar were corrected automatically.');
      } else {
        toast.success('Question added successfully!');
      }
    } catch (err) {
      console.error('addNewQuestion error', err);
      if (err.responseData?.corrected) {
        setNewQuestionText(err.responseData.correctedText);
      }
      toast.error(err.responseData?.message || err.message || 'Unexpected error when adding question.');
    } finally {
      setIsSubmittingQuestion(false);
    }
  };

  /**
   * Handle editing a question or reply
   *
   * This function:
   * 1. Finds the post in the debate tree
   * 2. Calls the appropriate API to update the post
   * 3. Updates the local state with the new text
   * 4. Handles tag, file, and URL updates
   * Requires authentication and user must be the author.
   *
   * @param {string} postId - The ID of the post to edit
   * @param {string} newText - The new text content
   * @param {string} type - 'question' or 'reply'
   * @param {Object} editData - { tag, files, urls }
   */
  const handleEditPost = async (postId, newText, type, editData = {}) => {
    try {
      if (!isAuthenticated) {
        toast.error('Please login to edit posts');
        return;
      }

      const { tag, files, urls } = editData;
      console.log('📝 handleEditPost called:', { postId, newText, type, tag, filesCount: files?.length, urlsCount: urls?.length });

      // Call the appropriate API
      if (type === 'question') {
        console.log('📝 Updating question:', postId, { text: newText, tag });
        await questionsAPI.update(postId, { text: newText, tag });

        // Upload new files
        for (const file of files || []) {
          try {
            console.log('📤 Uploading file:', file.name);
            await filesAPI.upload(file, postId, null, user?.email || 'Anonymous');
            console.log('✅ File uploaded:', file.name);
          } catch (err) {
            console.error('❌ Failed to upload file:', file.name, err);
            toast.error(`Failed to upload ${file.name}`);
          }
        }

        // Add new URLs
        for (const url of urls || []) {
          try {
            console.log('🔗 Adding URL:', url);
            await filesAPI.addEvidenceUrl(normalizeUrl(url), postId, null);
            console.log('✅ URL added:', url);
          } catch (err) {
            console.error('❌ Failed to add URL:', url, err);
            toast.error(`Failed to add URL: ${url}`);
          }
        }
      } else {
        console.log('📝 Updating reply:', postId, { text: newText });
        await repliesAPI.update(postId, { text: newText });

        // Upload new files
        for (const file of files || []) {
          try {
            console.log('📤 Uploading file:', file.name);
            await filesAPI.upload(file, null, postId, user?.email || 'Anonymous');
            console.log('✅ File uploaded:', file.name);
          } catch (err) {
            console.error('❌ Failed to upload file:', file.name, err);
            toast.error(`Failed to upload ${file.name}`);
          }
        }

        // Add new URLs
        for (const url of urls || []) {
          try {
            console.log('🔗 Adding URL:', url);
            await filesAPI.addEvidenceUrl(normalizeUrl(url), null, postId);
            console.log('✅ URL added:', url);
          } catch (err) {
            console.error('❌ Failed to add URL:', url, err);
            toast.error(`Failed to add URL: ${url}`);
          }
        }
      }

      // Reload data to get updated attachments/URLs
      console.log('🔄 Reloading debate data...');
      await loadDebateData();
      console.log('✅ Debate data reloaded');

      toast.success('Post updated successfully!');
    } catch (err) {
      console.error('❌ Failed to edit post:', err);
      toast.error('Failed to edit post. Please try again.');
      throw err; // Re-throw to let Card component handle the error
    }
  };

  /**
   * Helper function to recursively remove an attachment from the questions tree
   */
  const removeAttachmentFromTree = (attachmentId, questions) => {
    return questions.map(question => {
      let updated = { ...question };

      // Remove from this question's evidence files
      if (updated.evidence && updated.evidence.files) {
        updated.evidence.files = updated.evidence.files.filter(file => file.id !== attachmentId);
      }

      // Recursively remove from replies
      if (updated.replies && updated.replies.length > 0) {
        updated.replies = removeAttachmentFromTree(attachmentId, updated.replies);
      }

      return updated;
    });
  };

  /**
   * Helper function to recursively remove an evidence URL from the questions tree
   */
  const removeUrlFromTree = (urlToRemove, questions) => {
    return questions.map(question => {
      let updated = { ...question };

      // Remove from this question's evidence URLs
      if (updated.evidence && updated.evidence.urls) {
        updated.evidence.urls = updated.evidence.urls.filter(url => url !== urlToRemove);
      }

      // Recursively remove from replies
      if (updated.replies && updated.replies.length > 0) {
        updated.replies = removeUrlFromTree(urlToRemove, updated.replies);
      }

      return updated;
    });
  };

  /**
   * Handle deleting an attachment
   */
  const handleDeleteAttachment = async (attachmentId) => {
    try {
      await filesAPI.delete(attachmentId);
      toast.success('Attachment deleted');
      // Update local state to remove the attachment without reloading
      setDebateData(prevData => ({
        ...prevData,
        questions: removeAttachmentFromTree(attachmentId, prevData.questions)
      }));
    } catch (err) {
      console.error('Failed to delete attachment:', err);
      toast.error('Failed to delete attachment');
    }
  };

  /**
   * Handle deleting an evidence URL
   */
  const handleDeleteEvidenceUrl = async (url, postId, type) => {
    try {
      // Get all evidence URLs for this post
      const questionId = type === 'question' ? postId : null;
      const replyId = type === 'reply' ? postId : null;
      const evidenceUrls = await filesAPI.getEvidenceUrls(questionId, replyId);
      
      // Find the URL object that matches
      const urlObj = evidenceUrls.find(ev => ev.url === url);
      if (urlObj && urlObj.id) {
        await filesAPI.deleteEvidenceUrl(urlObj.id);
        toast.success('URL deleted');
        // Update local state to remove the URL without reloading
        setDebateData(prevData => ({
          ...prevData,
          questions: removeUrlFromTree(url, prevData.questions)
        }));
      } else {
        toast.error('URL not found');
      }
    } catch (err) {
      console.error('Failed to delete URL:', err);
      toast.error('Failed to delete URL');
    }
  };

  /**
   * Post a reply to a question or another reply
   *
   * This function:
   * 1. Finds the parent post in the debate tree
   * 2. Creates a new reply object
   * 3. Sets the reply's side to the OPPOSITE of the parent (for alternating columns)
   * 4. Adds the reply to the parent's replies array
   * 5. Attaches evidence (files and URLs) if provided
   * 6. Converts files to base64 data URLs for download/viewing
   * Requires authentication.
   *
   * @param {string} parentId - The ID of the post being replied to
   */
  const postReply = async (parentId) => {
    if (submittingReplies[parentId]) return;
    // Check authentication first
    if (!isAuthenticated) {
      showLoginModal('reply to this post');
      return;
    }

    const text = drafts[parentId] || '';
    if (!text.trim()) return toast.error('Enter reply');

    // Get evidence for this reply
    const files = evidenceFiles[parentId] || [];
    const urls = evidenceUrls[parentId] || [];

    // Find the parent post to determine if it's a question or reply
    const parent = findPostById(parentId, debateData.questions);
    if (!parent) {
      toast.error('Parent post not found');
      return;
    }

    setSubmittingReplies(prev => ({ ...prev, [parentId]: true }));
    try {
      // Determine the opposite side
      const replySide = parent.side === 'left' ? 'right' : 'left';

      // Determine if parent is a question
      const isQuestion = debateData.questions.some(q => q.id === parent.id);

      console.log('💬 Posting reply:', {
        parentId,
        parentSide: parent.side,
        replySide,
        isQuestion,
        parentType: isQuestion ? 'question' : 'reply',
        parentDepth: parent.depth
      });

      // Build reply data
      const replyData = {
        text: text.trim(),
        side: replySide,
        author: user?.email || 'Anonymous',
        depth: isQuestion ? 0 : (parent.depth || 0) + 1,
        uniqueId: generateUniqueId('r')
      };

      // Add either question or parentReply reference
      if (isQuestion) {
        replyData.question = { id: parent.id };
      } else {
        replyData.parentReply = { id: parent.id };
      }

      console.log('💬 Reply data to send:', replyData);

      // Save to backend API
      const savedReply = await repliesAPI.create(replyData);
      console.log('💬 Saved reply:', savedReply);

      // Defensive check: ensure we have an id before attempting uploads
      if (!savedReply || !savedReply.id) {
        toast.error('Reply saved but no ID returned from server; cannot attach files.');
        return;
      }

      // Upload files to backend (instead of converting to base64)
      const uploadedAttachments = [];
      for (const file of files) {
        try {
          const attachment = await filesAPI.upload(file, null, savedReply.id, user?.email || 'Anonymous');
          uploadedAttachments.push(attachment);
        } catch (err) {
          console.error('Failed to upload file:', file.name, err);
          toast.error(`Failed to upload ${file.name}. ${err.message}`);
        }
      }

      // Add evidence URLs to backend
      for (const url of urls) {
        try {
          await filesAPI.addEvidenceUrl(url, null, savedReply.id);
        } catch (err) {
          console.error('Failed to add evidence URL:', url, err);
        }
      }

      // Fetch canonical attachments and evidence URLs from backend to ensure UI shows saved data
      let canonicalAttachments = uploadedAttachments;
      let canonicalUrls = urls;

      try {
        const atts = await filesAPI.getAttachments(null, savedReply.id);
        if (Array.isArray(atts)) canonicalAttachments = atts;
      } catch (err) {
        console.warn('Could not fetch attachments after upload, falling back to uploaded attachments:', err.message);
      }

      try {
        const evs = await filesAPI.getEvidenceUrls(null, savedReply.id);
        if (Array.isArray(evs)) canonicalUrls = evs.map(e => e.url);
      } catch (err) {
        console.warn('Could not fetch evidence URLs after upload, falling back to provided urls:', err.message);
      }

      // Prepare evidence for local display (use canonical data from backend)
      const evidence = {
        files: (canonicalAttachments || []).map(att => ({
          name: att.fileName,
          size: att.fileSize,
          type: att.fileType,
          dataUrl: att.storageUrl  // Use storageUrl instead of base64
        })),
        urls: canonicalUrls || []
      };

      // Add evidence to the saved reply for immediate display
      const replyWithEvidence = {
        ...savedReply,
        evidence
      };

      // Update local state with the saved reply
      setDebateData(prev => {
        const newData = deepCopy(prev);
        const parentInState = findPostById(parentId, newData.questions);

        if (parentInState) {
          parentInState.replies = parentInState.replies || [];
          parentInState.replies = rankReplySiblings([...parentInState.replies, replyWithEvidence]);
        }

        return newData;
      });

      // Clear the draft, evidence, and close the form
      setDrafts(prev => ({ ...prev, [parentId]: '' }));
      setEvidenceFiles(prev => ({ ...prev, [parentId]: [] }));
      setEvidenceUrls(prev => ({ ...prev, [parentId]: [] }));
      setOpenForms(prev => ({ ...prev, [parentId]: false }));

      if (savedReply.aiChecksSkipped) {
        setAiStatus(status => ({ ...status, status: 'unavailable' }));
        toast.info('Reply posted without AI checks because the AI service is unavailable.');
      } else if (savedReply.text !== text.trim()) {
        toast.info('Reply posted. Spelling and grammar were corrected automatically.');
      } else {
        toast.success('Reply posted successfully!');
      }
    } catch (err) {
      console.error('Failed to save reply - Full error:', err);
      console.error('Error message:', err.message);
      console.error('Error stack:', err.stack);
      if (err.responseData?.corrected) {
        setDrafts(prev => ({ ...prev, [parentId]: err.responseData.correctedText }));
      }
      toast.error(err.responseData?.message || `Failed to post reply. Error: ${err.message || 'Please try again.'}`);
    } finally {
      setSubmittingReplies(prev => ({ ...prev, [parentId]: false }));
    }
  };

  /**
   * Handle voting (upvote or downvote)
   *
   * Market standard voting behavior:
   * - If user hasn't voted: add the vote
   * - If user voted the same way: remove the vote (toggle off)
   * - If user voted differently: change the vote (decrement old, increment new)
   * Requires authentication.
   *
   * @param {'up'|'down'} type - Type of vote
   * @param {string} id - ID of the post being voted on
   */
  const handleVote = async (type, id) => {
    // Check authentication first
    if (!isAuthenticated) {
      showLoginModal('vote on this post');
      return;
    }

    const key = id + '-' + (user?.email || 'Anonymous');
    const currentVote = userVotes.current[key];

    // Determine the action: add, remove, or change vote
    let action;
    if (!currentVote) {
      action = 'add'; // No existing vote, add new one
    } else if (currentVote === type) {
      action = 'remove'; // Same vote, remove it (toggle off)
    } else {
      action = 'change'; // Different vote, change it
    }

    // Send vote to backend API
    try {
      const isQuestion = id.startsWith('q-') || debateData.questions.some(q => q.id === id);

      if (isQuestion) {
        await questionsAPI.vote(id, type, action);
      } else {
        await repliesAPI.vote(id, type, action);
      }
    } catch (err) {
      console.error('Failed to vote:', err);
      toast.error('Failed to register vote');
      return;
    }

    setDebateData(prev => {
      const newData = deepCopy(prev);
      const target = findPostById(id, newData.questions);

      if (target) {
        target.votes = target.votes || { up: 0, down: 0 };

        if (action === 'add') {
          target.votes[type]++;
        } else if (action === 'remove') {
          target.votes[type]--;
        } else if (action === 'change') {
          target.votes[currentVote]--;
          target.votes[type]++;
        }
      }

      return newData;
    });

    // Update user's vote tracking
    if (action === 'remove') {
      delete userVotes.current[key];
    } else {
      userVotes.current[key] = type;
    }
  };

  // =====================================================================
  // RENDERING HELPERS
  // =====================================================================

  /**
   * Render a Card component for a given node
   *
   * This is a wrapper that passes all necessary props to the Card component.
   *
   * @param {object} node - The question or reply to render
   * @param {number} depth - How deep in the tree (0 = question, 1+ = reply)
   * @returns {JSX.Element} - Card component
   */
  const renderCardForNode = (node, depth, isSearchMatch = false, searchInfo = null, expandByDefault = false) => {
    const hasMatchingChildReplies = depth === 0
      ? !!(searchInfo && searchInfo.matchingReplyIds && searchInfo.matchingReplyIds.size > 0)
      : (searchInfo && searchInfo.matchingReplyIds ? hasDescendantMatch(node, searchInfo.matchingReplyIds) : false);

    const isExpanded = isNodeExpanded(node.id, hasMatchingChildReplies || expandByDefault);

    return (
      <Card
        node={node}
        depth={depth}
        copied={copied}
        toggleForm={toggleForm}
        openForms={openForms}
        drafts={drafts}
        setDrafts={setDrafts}
        postReply={postReply}
        handleVote={handleVote}
        copyUniqueId={copyUniqueId}
        leftLabel={leftLabel}
        rightLabel={rightLabel}
        evidenceFiles={evidenceFiles}
        setEvidenceFiles={setEvidenceFiles}
        evidenceUrls={evidenceUrls}
        setEvidenceUrls={setEvidenceUrls}
        submittingReplies={submittingReplies}
        aiStatus={aiStatus}
        user={user}
        onEdit={handleEditPost}
        onEditingChange={handleEditingChange}
        onDeleteAttachment={handleDeleteAttachment}
        onDeleteEvidenceUrl={handleDeleteEvidenceUrl}
        userVotes={userVotes.current}
        isExpanded={isExpanded}
        onToggleReplies={toggleReplies}
        onTagClick={(tag) => setFilterTag(tag)}
        isSearchMatch={isSearchMatch}
      />
    );
  };

  /**
   * Build a flattened list of all nodes in a question thread
   *
   * This performs a depth-first traversal of the question and all its nested replies,
   * returning a flat array where each item has { node, depth }.
   *
   * Example tree:
   *   Question (depth 0)
   *     ├─ Reply1 (depth 1)
   *     │   └─ Reply1.1 (depth 2)
   *     └─ Reply2 (depth 1)
   *
   * Returns: [{node: Question, depth: 0}, {node: Reply1, depth: 1}, {node: Reply1.1, depth: 2}, {node: Reply2, depth: 1}]
   *
   * @param {object} question - The root question object
   * @returns {Array} - Flattened array of {node, depth} objects
   */
  const buildThreadRows = (question) => {
    const rows = [];

    // Recursive depth-first search
    const dfs = (node, depth) => {
      rows.push({ node, depth });

      // Recursively add all replies
      if (Array.isArray(node.replies) && node.replies.length > 0) {
        for (const r of node.replies) {
          dfs(r, depth + 1);
        }
      }
    };

    dfs(question, 0);
    return rows;
  };

  /**
   * =====================================================================
   * CORE RENDERING LOGIC - renderQuestion()
   * =====================================================================
   *
   * This is the most complex function in the app. It determines how to display
   * a question and all its replies in a two-column layout with parent-child pairing.
   *
   * KEY ALGORITHM:
   * --------------
   * 1. When a post has replies, it gets DUPLICATED in a new row alongside its first reply
   * 2. Additional sibling replies appear in separate rows
   * 3. This creates the pattern:
   *    Row 1: Question (left) → Answer1 (right)
   *    Row 2: Answer2 (right) [alone]
   *    Row 3: Answer1 (right) → SubAnswer (left)  <- Answer1 is DUPLICATED here
   *
   * @param {object} q - The question object to render
   * @returns {JSX.Element} - The rendered question section
   */
  const renderQuestion = (q, searchInfo = null) => {
    // Check if this question is expanded by user click OR auto-expanded because search matches a reply
    const hasSearchMatchInReplies = !!(searchInfo && searchInfo.matchingReplyIds && searchInfo.matchingReplyIds.size > 0);
    const isQuestionExpanded = isNodeExpanded(q.id, hasSearchMatchInReplies);

    const renderRows = [];
    const processedAsChild = new Set();

    // If the question has replies and is not expanded, show only the question card
    if (q.replies && q.replies.length > 0 && !isQuestionExpanded) {
      renderRows.push({
        type: 'single',
        row: { node: q, depth: 0 }
      });
    } else {
      const processNode = (nodeRow, isFirstOccurrence = true) => {
        const { node, depth } = nodeRow;

        const hasMatchingChildReplies = depth === 0
          ? hasSearchMatchInReplies
          : (searchInfo && searchInfo.matchingReplyIds ? hasDescendantMatch(node, searchInfo.matchingReplyIds) : false);

        const isThisNodeRepliesExpanded = isNodeExpanded(node.id, hasMatchingChildReplies);

        const directChildren = (node.replies || []).map(child => ({ node: child, depth: depth + 1 }));

        if (directChildren.length > 0 && isThisNodeRepliesExpanded) {
          for (let i = 0; i < directChildren.length; i++) {
            const child = directChildren[i];

            renderRows.push({
              type: 'paired',
              parent: nodeRow,
              child: child
            });
            processedAsChild.add(child.node.id);

            processNode(child, false);
          }
        } else {
          if (isFirstOccurrence && !processedAsChild.has(node.id)) {
            renderRows.push({
              type: 'single',
              row: nodeRow
            });
          }
        }
      };

      processNode({ node: q, depth: 0 }, true);
    }

    return (
      <div
        key={`q-${q.id}`}
        className={`question-section ${q.side || 'left'}`}
        data-testid={`question-section-${q.id}`}
        data-uniqueid={q.uniqueId}
        style={{ marginBottom: '14px' }}
      >
        {renderRows.map((item, idx) => {
          if (item.type === 'paired') {
            const { parent, child } = item;
            const arrowDirection = parent.node.side === 'left' ? 'right' : 'left';

            const isParentMatch = !!(searchInfo && (
              (parent.depth === 0 && searchInfo.questionMatch) ||
              searchInfo.matchingReplyIds?.has(parent.node.id)
            ));
            const isChildMatch = !!(searchInfo && searchInfo.matchingReplyIds?.has(child.node.id));

            return (
              <div
                key={`row-${parent.node.id}-${child.node.id}-${idx}`}
                className="thread-row"
                data-testid={`thread-row-paired-${parent.node.id}-${child.node.id}`}
                style={{
                  gap: '16px',
                  alignItems: 'center',
                  marginBottom: '8px',
                  position: 'relative'
                }}
              >
                {/* Left column */}
                <div className="left-cell" data-testid={`thread-row-left-${parent.node.id}-${child.node.id}`}>
                  {parent.node.side === 'left'
                    ? renderCardForNode(parent.node, parent.depth, isParentMatch, searchInfo)
                    : (child.node.side === 'left' ? renderCardForNode(child.node, child.depth, isChildMatch, searchInfo) : null)
                  }
                </div>

                {/* Arrow indicator in the center */}
                <div className="thread-row-mobile-arrow">{parent.node.side === 'left' ? '↓' : '↑'}</div>
                <div data-testid={`thread-row-arrow-${parent.node.id}-${child.node.id}`} style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  transform: 'translate(-50%, -50%)',
                  fontSize: '32px',
                  color: '#3b82f6',
                  fontWeight: 'bold',
                  textShadow: '0 2px 4px rgba(0,0,0,0.1)',
                  zIndex: 10,
                  pointerEvents: 'none'
                }}>
                  {arrowDirection === 'right' ? '→' : '←'}
                </div>

                {/* Right column */}
                <div className="right-cell" data-testid={`thread-row-right-${parent.node.id}-${child.node.id}`}>
                  {parent.node.side === 'right'
                    ? renderCardForNode(parent.node, parent.depth, isParentMatch, searchInfo)
                    : (child.node.side === 'right' ? renderCardForNode(child.node, child.depth, isChildMatch, searchInfo) : null)
                  }
                </div>
              </div>
            );
          } else {
            const { row } = item;
            const isMatch = !!(searchInfo && (
              (row.depth === 0 && searchInfo.questionMatch) ||
              searchInfo.matchingReplyIds?.has(row.node.id)
            ));

            return (
              <div
                key={`row-${row.node.id}-${idx}`}
                className="thread-row"
                data-testid={`thread-row-single-${row.node.id}`}
                style={{
                  gap: '16px',
                  alignItems: 'start',
                  marginBottom: '8px'
                }}
              >
                <div className="left-cell" data-testid={`thread-row-single-left-${row.node.id}`}>
                  {row.node.side === 'left' ? renderCardForNode(row.node, row.depth, isMatch, searchInfo) : null}
                </div>
                <div className="right-cell" data-testid={`thread-row-single-right-${row.node.id}`}>
                  {row.node.side === 'right' ? renderCardForNode(row.node, row.depth, isMatch, searchInfo) : null}
                </div>
              </div>
            );
          }
        })}
      </div>
    );
  };

  // =====================================================================
  // MAIN RENDER
  // =====================================================================

  /**
   * Board content - either show questions or empty state
   */
  const trimmedFilter = (filterTag || '').trim();

  // Map each question to its search match results
  const searchResultsMap = useMemo(() => {
    const map = new Map();
    if (!trimmedFilter) return map;
    for (const q of debateData.questions) {
      map.set(q.id, searchDebateThread(q, trimmedFilter));
    }
    return map;
  }, [debateData.questions, trimmedFilter]);

  // Questions filtered by search keyword or tag
  const filteredQuestions = useMemo(() => {
    if (!trimmedFilter) return debateData.questions;
    return debateData.questions.filter(q => {
      const res = searchResultsMap.get(q.id);
      return res && res.matches;
    });
  }, [debateData.questions, trimmedFilter, searchResultsMap]);

  // Search statistics for match count badge
  const searchStats = useMemo(() => {
    if (!trimmedFilter) return null;
    let questionsCount = 0;
    let repliesCount = 0;
    for (const q of filteredQuestions) {
      const res = searchResultsMap.get(q.id);
      if (res) {
        if (res.questionMatch) questionsCount++;
        repliesCount += res.replyMatchCount || 0;
      }
    }
    return { questionsCount, repliesCount, totalDebates: filteredQuestions.length };
  }, [filteredQuestions, searchResultsMap, trimmedFilter]);

  const timestampPost = timestamp ? findPostByUniqueId(timestamp, filteredQuestions) : null;
  const selectedRepliesPath = (
    (selectedRepliesNodeId && findNodePath(filteredQuestions, selectedRepliesNodeId)) ||
    (timestampPost && findNodePath(filteredQuestions, timestampPost.id))
  ) || (filteredQuestions[0] ? [filteredQuestions[0]] : []);
  const selectedRepliesNode = selectedRepliesPath[selectedRepliesPath.length - 1] || null;
  const selectedRootQuestion = selectedRepliesPath[0] || null;
  const selectedSearchInfo = selectedRootQuestion ? searchResultsMap.get(selectedRootQuestion.id) : null;
  const selectedSiblings = selectedRepliesPath.length > 1
    ? selectedRepliesPath[selectedRepliesPath.length - 2].replies || []
    : filteredQuestions;
  const selectedSiblingIndex = selectedRepliesNode
    ? selectedSiblings.findIndex(node => node.id === selectedRepliesNode.id)
    : -1;
  const visibleSelectedReplies = selectedRepliesNode
    ? (selectedRepliesNode.replies || []).filter(reply => (
      !trimmedFilter ||
      selectedSearchInfo?.matchingReplyIds?.has(reply.id) ||
      hasDescendantMatch(reply, selectedSearchInfo?.matchingReplyIds || new Set())
    ))
    : [];

  const renderDebateMapNode = (node, depth = 0) => (
    <div className="replies-right-map-branch" key={node.id}>
      <button
        type="button"
        className={`replies-right-map-node${selectedRepliesNode?.id === node.id ? ' selected' : ''}`}
        style={{ '--map-depth': depth }}
        onClick={() => setSelectedRepliesNodeId(node.id)}
        aria-current={selectedRepliesNode?.id === node.id ? 'page' : undefined}
        data-testid={`replies-right-map-node-${node.id}`}
      >
        <strong>{node.author || (depth === 0 ? 'Question' : 'Reply')}</strong>
        <span>{(node.text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 68)}</span>
      </button>
      {(node.replies || []).map(reply => renderDebateMapNode(reply, depth + 1))}
    </div>
  );

  const renderDebateTreeNode = (node, depth, searchInfo, isQuestion = false) => {
    const matchingReplyIds = searchInfo?.matchingReplyIds || new Set();
    const visibleReplies = (node.replies || []).filter(reply => (
      !trimmedFilter ||
      matchingReplyIds.has(reply.id) ||
      hasDescendantMatch(reply, matchingReplyIds)
    ));
    const hasVisibleReplies = visibleReplies.length > 0;
    const isExpanded = isNodeExpanded(node.id, true);
    const isSearchMatch = trimmedFilter && (
      (isQuestion && searchInfo?.questionMatch) ||
      (!isQuestion && matchingReplyIds.has(node.id))
    );

    return (
      <div
        className={`debate-tree-branch${isQuestion ? ' debate-tree-question' : ''}`}
        key={node.id}
        role="treeitem"
        aria-level={depth + 1}
        aria-expanded={hasVisibleReplies ? isExpanded : undefined}
        data-testid={`debate-tree-node-${node.id}`}
      >
        <div className={`debate-tree-node-card${node.side === 'right' ? ' con' : ' pro'}`}>
          {renderCardForNode(node, depth, !!isSearchMatch, searchInfo, true)}
        </div>
        {hasVisibleReplies && isExpanded && (
          <div className="debate-tree-children" role="group">
            {visibleReplies.map(reply => renderDebateTreeNode(reply, depth + 1, searchInfo))}
          </div>
        )}
      </div>
    );
  };

  const debateTreeContent = (
    <section className="debate-tree-view" data-testid="debate-tree-view">
      <header className="debate-tree-topic">
        <span className="debate-tree-topic-icon" aria-hidden="true">◎</span>
        <div>
          <span className="debate-tree-eyebrow">Main debate</span>
          <h1>{debateData.topic || topic}</h1>
          <p>Questions and replies are connected to the post they respond to.</p>
        </div>
      </header>
      {debateData.questions.length === 0 ? (
        <div className="debate-tree-empty" data-testid="empty-state">
          No questions yet. Add one below to start a debate.
        </div>
      ) : filteredQuestions.length === 0 ? (
        <div className="debate-tree-empty" data-testid="search-no-results">
          No debates found matching “{filterTag}”.
        </div>
      ) : (
        <div className="debate-tree-branches" role="tree" aria-label="Questions and replies">
          {filteredQuestions.map(question => (
            <React.Fragment key={question.id}>
              {renderDebateTreeNode(question, 0, searchResultsMap.get(question.id), true)}
            </React.Fragment>
          ))}
        </div>
      )}
      <div className="debate-tree-legend" aria-label="Debate sides">
        <span><i className="pro" />{leftLabel}</span>
        <span><i className="con" />{rightLabel}</span>
      </div>
    </section>
  );

  const graphNodeWidth = 260;
  const graphColumnGap = 350;
  const graphNodeHeight = 116;
  const graphPositions = [];
  const graphEdges = [];
  let graphNextLeafY = 90;
  let graphMaxDepth = 0;

  const layoutGraphNode = (node, depth, parentId, searchInfo, isQuestion = false) => {
    const matchingReplyIds = searchInfo?.matchingReplyIds || new Set();
    const visibleReplies = (node.replies || []).filter(reply => (
      !trimmedFilter ||
      matchingReplyIds.has(reply.id) ||
      hasDescendantMatch(reply, matchingReplyIds)
    ));
    const childYPositions = visibleReplies.map(reply => (
      layoutGraphNode(reply, depth + 1, node.id, searchInfo)
    ));
    const y = childYPositions.length > 0
      ? (childYPositions[0] + childYPositions[childYPositions.length - 1]) / 2
      : graphNextLeafY;

    if (childYPositions.length === 0) {
      graphNextLeafY += 156;
    }

    graphMaxDepth = Math.max(graphMaxDepth, depth);
    graphPositions.push({
      id: node.id,
      node,
      depth,
      isQuestion,
      x: 30 + depth * graphColumnGap,
      y,
      searchInfo
    });
    if (parentId !== null) graphEdges.push({ from: parentId, to: node.id });
    return y;
  };

  const graphQuestionYPositions = debateView === 'tree-graph'
    ? filteredQuestions.map(question => (
      layoutGraphNode(question, 1, 'debate-topic', searchResultsMap.get(question.id), true)
    ))
    : [];
  const graphPositionsById = new Map(graphPositions.map(position => [position.id, position]));
  const graphTopicY = graphQuestionYPositions.length > 0
    ? (graphQuestionYPositions[0] + graphQuestionYPositions[graphQuestionYPositions.length - 1]) / 2
    : 90;
  const graphCanvasWidth = 60 + graphMaxDepth * graphColumnGap + graphNodeWidth;
  const graphCanvasHeight = Math.max(300, graphNextLeafY + 20);
  const graphTopic = debateData.topic || topic;
  const graphSelectedMatch = !!(selectedSearchInfo && (
    (selectedRepliesPath.length === 1 && selectedSearchInfo.questionMatch) ||
    selectedSearchInfo.matchingReplyIds?.has(selectedRepliesNode?.id)
  ));

  const treeGraphContent = (
    <section className="debate-graph-view" data-testid="debate-tree-graph-view">
      <header className="debate-graph-heading">
        <span>Knowledge graph</span>
        <p>Explore questions and replies as connected branches. Select a node to open its full post.</p>
      </header>
      <div className="debate-graph-scroll" data-testid="debate-graph-scroll">
            <div
              className="debate-graph-canvas"
              role="tree"
              aria-label="Debate topic, questions, and replies"
              style={{ width: graphCanvasWidth, height: graphCanvasHeight }}
            >
              <svg
                className="debate-graph-edges"
                width={graphCanvasWidth}
                height={graphCanvasHeight}
                aria-hidden="true"
              >
                <defs>
                  <marker id="debate-graph-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                    <path d="M0,0 L8,4 L0,8 z" />
                  </marker>
                </defs>
                {graphEdges.map(edge => {
                  const parent = edge.from === 'debate-topic'
                    ? { x: 30, y: graphTopicY }
                    : graphPositionsById.get(edge.from);
                  const child = graphPositionsById.get(edge.to);
                  if (!parent || !child) return null;
                  const startX = parent.x + graphNodeWidth;
                  const endX = child.x;
                  const startY = parent.y;
                  const endY = child.y;
                  const curveX = (startX + endX) / 2;
                  return (
                    <path
                      key={`${edge.from}-${edge.to}`}
                      className={`debate-graph-edge${child.node.side === 'right' ? ' con' : ' pro'}`}
                      d={`M ${startX} ${startY} C ${curveX} ${startY}, ${curveX} ${endY}, ${endX} ${endY}`}
                      markerEnd="url(#debate-graph-arrow)"
                    />
                  );
                })}
              </svg>
              <div
                className="debate-graph-node debate-graph-topic-node"
                style={{ left: 30, top: graphTopicY - graphNodeHeight / 2 }}
                role="treeitem"
                aria-level={1}
                data-testid="debate-graph-topic-node"
              >
                <span className="debate-graph-node-kind">Main debate</span>
                <strong>{graphTopic}</strong>
              </div>
              {graphPositions.map(position => {
                const isSelected = selectedRepliesNode?.id === position.id;
                const isSearchMatch = trimmedFilter && (
                  (position.isQuestion && position.searchInfo?.questionMatch) ||
                  (!position.isQuestion && position.searchInfo?.matchingReplyIds?.has(position.id))
                );
                const plainText = (position.node.text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
                return (
                  <button
                    type="button"
                    key={position.id}
                    className={`debate-graph-node ${position.node.side === 'right' ? 'con' : 'pro'}${isSelected ? ' selected' : ''}${isSearchMatch ? ' search-match' : ''}`}
                    style={{ left: position.x, top: position.y - graphNodeHeight / 2 }}
                    onClick={() => setSelectedRepliesNodeId(position.id)}
                    role="treeitem"
                    aria-level={position.depth + 1}
                    aria-selected={isSelected}
                    data-testid={`debate-graph-node-${position.id}`}
                  >
                    <span className="debate-graph-node-meta">
                      <strong>{position.node.author || (position.isQuestion ? 'Question' : 'Reply')}</strong>
                      <span>{position.isQuestion ? 'Question' : 'Reply'}{position.node.replies?.length ? ` · ${position.node.replies.length} replies` : ''}</span>
                    </span>
                    <span className="debate-graph-node-text">{plainText || 'No text provided.'}</span>
                    {position.node.tag && position.isQuestion && (
                      <span className="debate-graph-node-tag">{position.node.tag}</span>
                    )}
                  </button>
                );
              })}
            </div>
      </div>
      {debateData.questions.length === 0 ? (
        <div className="debate-graph-empty" data-testid="empty-state">
          No questions yet. Add one below to start a debate.
        </div>
      ) : filteredQuestions.length === 0 ? (
        <div className="debate-graph-empty" data-testid="search-no-results">
          No debates found matching “{filterTag}”.
        </div>
      ) : (
        <>
          <div className="debate-graph-legend" aria-label="Debate sides">
            <span><i className="pro" />{leftLabel}</span>
            <span><i className="con" />{rightLabel}</span>
          </div>
          {selectedRepliesNode && (
            <section className="debate-graph-selected" aria-label="Selected post">
              <h2>{selectedRepliesPath.length === 1 ? 'Selected question' : 'Selected reply'}</h2>
              {renderCardForNode(
                selectedRepliesNode,
                selectedRepliesPath.length - 1,
                graphSelectedMatch,
                selectedSearchInfo
              )}
            </section>
          )}
        </>
      )}
    </section>
  );

  const repliesOnRightContent = (
    <section className="replies-right-view" data-testid="replies-on-right-view">
      <header className="replies-right-topic">
        <span>Debate topic</span>
        <h1>{debateData.topic || topic}</h1>
      </header>

      <nav className="replies-right-breadcrumbs" aria-label="Debate path">
        <span>{debateData.topic || topic}</span>
        {selectedRepliesPath.map((node, index) => (
          <React.Fragment key={node.id}>
            <span className="replies-right-breadcrumb-separator">/</span>
            <button type="button" onClick={() => setSelectedRepliesNodeId(node.id)} aria-current={index === selectedRepliesPath.length - 1 ? 'page' : undefined}>
              {node.author || (index === 0 ? 'Question' : 'Reply')}
            </button>
          </React.Fragment>
        ))}
      </nav>

      <div className="replies-right-layout">
        <aside className="replies-right-map" aria-label="Debate map">
          <h2>Debate Map</h2>
          <p>Choose a question or reply to explore its responses.</p>
          <div className="replies-right-map-tree">
            {filteredQuestions.map(question => renderDebateMapNode(question))}
            {filteredQuestions.length === 0 && (
              <p className="replies-right-empty">
                {debateData.questions.length === 0 ? 'No questions yet.' : 'No matching questions.'}
              </p>
            )}
          </div>
        </aside>

        <section className="replies-right-selected" aria-label="Selected post">
          <div className="replies-right-panel-heading">
            <h2>{selectedRepliesNode ? (selectedRepliesPath.length === 1 ? 'Question' : 'Selected Reply') : 'Question'}</h2>
            {selectedRepliesNode && (
              <span>Depth {selectedRepliesPath.length - 1}</span>
            )}
          </div>
          {selectedRepliesNode ? (
            renderCardForNode(
              selectedRepliesNode,
              selectedRepliesPath.length - 1,
              !!(selectedSearchInfo && (
                (selectedRepliesPath.length === 1 && selectedSearchInfo.questionMatch) ||
                selectedSearchInfo.matchingReplyIds?.has(selectedRepliesNode.id)
              )),
              selectedSearchInfo
            )
          ) : (
            <div className="replies-right-empty">
              {trimmedFilter ? 'No debates found matching this search.' : 'No questions yet. Add one below to start a debate.'}
            </div>
          )}

          <div className="replies-right-sibling-controls">
            <button
              type="button"
              onClick={() => setSelectedRepliesNodeId(selectedSiblings[selectedSiblingIndex - 1]?.id)}
              disabled={selectedSiblingIndex <= 0}
              data-testid="replies-right-previous"
            >
              ← Previous
            </button>
            <span>{selectedSiblingIndex >= 0 ? `${selectedSiblingIndex + 1} of ${selectedSiblings.length}` : 'No selection'}</span>
            <button
              type="button"
              onClick={() => setSelectedRepliesNodeId(selectedSiblings[selectedSiblingIndex + 1]?.id)}
              disabled={selectedSiblingIndex < 0 || selectedSiblingIndex >= selectedSiblings.length - 1}
              data-testid="replies-right-next"
            >
              Next →
            </button>
          </div>
        </section>

        <section className="replies-right-replies" aria-label="Replies">
          <h2>{selectedRepliesPath.length > 1 ? 'Counter Replies' : 'Replies'}</h2>
          {selectedRepliesNode && visibleSelectedReplies.length > 0 ? (
            visibleSelectedReplies.map(reply => (
              <article className="replies-right-reply" key={reply.id} data-testid={`replies-right-reply-${reply.id}`}>
                <button type="button" className="replies-right-reply-select" onClick={() => setSelectedRepliesNodeId(reply.id)}>
                  Explore {reply.author || 'reply'} <span>→</span>
                </button>
                {renderCardForNode(
                  reply,
                  selectedRepliesPath.length,
                  !!selectedSearchInfo?.matchingReplyIds?.has(reply.id),
                  selectedSearchInfo
                )}
              </article>
            ))
          ) : (
            <p className="replies-right-empty">
              {selectedRepliesNode
                ? (trimmedFilter ? 'No matching replies under this post.' : 'No replies under this post yet.')
                : 'Select a question to view its replies.'}
            </p>
          )}
        </section>
      </div>

      {selectedRepliesNode && (
        <div className="replies-right-depth" aria-label={`Depth ${selectedRepliesPath.length - 1}`}>
          {Array.from({ length: Math.max(5, selectedRepliesPath.length) }, (_, index) => (
            <span key={index} className={index < selectedRepliesPath.length ? 'active' : ''} />
          ))}
        </div>
      )}
    </section>
  );

  /**
   * Board content - either show questions or empty state
   */
  const boardContent = debateData.questions.length === 0 ? (
    <div data-testid="empty-state" style={{ color: '#666', margin: '10px' }}>
      <i>No questions yet. Add one below to start a debate!</i>
    </div>
  ) : filteredQuestions.length === 0 ? (
    <div data-testid="search-no-results" style={{
      textAlign: 'center',
      padding: '40px 20px',
      background: '#f9fafb',
      borderRadius: '12px',
      border: '1px dashed #d1d5db',
      margin: '20px 0'
    }}>
      <div style={{ fontSize: '32px', marginBottom: '8px' }}>🔍</div>
      <div style={{ fontSize: '16px', fontWeight: '600', color: '#1f2937' }}>
        No debates found matching "{filterTag}"
      </div>
      <div style={{ fontSize: '13px', color: '#6b7280', marginTop: '4px', marginBottom: '14px' }}>
        Try searching by another keyword or tag (e.g. elections, politics)
      </div>
      <button
        className="btn primary"
        data-testid="clear-search-btn"
        onClick={() => setFilterTag('')}
      >
        Clear Search
      </button>
    </div>
  ) : (
    <div className="board-full" data-testid="board-full">
      {/* Render each question thread without ghost <hr> separators */}
      {filteredQuestions.map((q, idx) => (
        <React.Fragment key={`thread-${q.id}`}>
          {idx > 0 && <hr className="question-sep" data-testid={`question-separator-${q.id}`} />}
          {renderQuestion(q, searchResultsMap.get(q.id))}
        </React.Fragment>
      ))}
    </div>
  );

  return (
    <>
      {/* Main container with top padding for spacing from navbar */}
      <div className="container" style={{ paddingTop: '24px' }} data-testid="debate-board-container">
        {/* Loading indicator above add question section */}
        {loading && (
          <div data-testid="loading-indicator" style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '40px 20px',
            gap: '12px',
            marginBottom: '16px'
          }}>
            <div data-testid="loading-spinner" style={{
              width: '40px',
              height: '40px',
              border: '4px solid #e5e7eb',
              borderTop: '4px solid #3b82f6',
              borderRadius: '50%',
              animation: 'spin 1s linear infinite'
            }}></div>

            <div data-testid="loading-text" style={{ fontSize: '16px', color: '#6b7280', fontWeight: '500' }}>
              Loading page...
            </div>
          </div>
        )}

        {/* Search/filter input */}
        <div className="search-bar-container">
          <div className="search-input-wrapper">
            <span className="search-icon">🔍</span>
            <input
              id="tagSearch"
              data-testid="search-by-tag-input"
              placeholder="Search keyword or tag (e.g. evm, election)..."
              value={filterTag}
              onChange={(e) => setFilterTag(e.target.value)}
            />
            {filterTag && (
              <button
                type="button"
                className="search-clear-btn"
                data-testid="search-input-clear-btn"
                onClick={() => setFilterTag('')}
                title="Clear search"
              >
                ×
              </button>
            )}
          </div>

          {/* Search match stats badge */}
          {searchStats && (
            <div className="search-badge" data-testid="search-results-count">
              <span>
                Found <strong>{searchStats.totalDebates}</strong> debate{searchStats.totalDebates === 1 ? '' : 's'}
                {searchStats.totalDebates > 0 && ` (${searchStats.questionsCount} question${searchStats.questionsCount === 1 ? '' : 's'}, ${searchStats.repliesCount} repl${searchStats.repliesCount === 1 ? 'y' : 'ies'})`}
              </span>
              <span className="clear-link" onClick={() => setFilterTag('')}>Clear</span>
            </div>
          )}

          {/* Auto-refresh indicator */}
          {isPolling && (
            <span style={{ fontSize: '12px', color: '#6b7280', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <span data-testid="refresh-indicator" style={{ animation: 'spin 1s linear infinite' }}>↻</span>
              Refreshing...
            </span>
          )}
        </div>

        {/* Column headers showing left and right labels */}
        {debateView === 'face-to-face' && (
          <div className="columns-header" style={{ marginBottom: '8px' }}>
            <div className="header-left" data-testid="left-column-header">{leftLabel}</div>
            <div className="header-right" data-testid="right-column-header">{rightLabel}</div>
          </div>
        )}

        {/* Main debate board - hide while loading */}
        {!loading && (
          debateView === 'answers-right'
            ? repliesOnRightContent
            : debateView === 'tree'
              ? debateTreeContent
              : debateView === 'tree-graph'
                ? treeGraphContent
              : <div id="board" data-testid="debate-board">{boardContent}</div>
        )}

        {/* Form to add new question */}
        <div className="add-question" data-testid="add-question-section">
          <h3 data-testid="add-question-heading">Add New Question</h3>

          {/* Side selector (left/right radio buttons) */}
          <div className="side-selector" style={{ marginTop: '8px', display: 'flex', gap: '8px' }}>
            <label
              data-testid="side-selector-left"
              className={`side-option left ${newQuestionSide === 'left' ? 'selected' : ''}`}
              onClick={() => setNewQuestionSide('left')}
            >
               <input
                 type="radio"
                 data-testid="side-selector-left-radio"
                 name="side"
                 value="left"
                 checked={newQuestionSide === 'left'}
                 onChange={() => setNewQuestionSide('left')}
               />
               <span className="option-name">{leftLabel}</span>
            </label>
            <label
              data-testid="side-selector-right"
              className={`side-option right ${newQuestionSide === 'right' ? 'selected' : ''}`}
              onClick={() => setNewQuestionSide('right')}
            >
               <input
                 type="radio"
                 data-testid="side-selector-right-radio"
                 name="side"
                 value="right"
                 checked={newQuestionSide === 'right'}
                 onChange={() => setNewQuestionSide('right')}
               />
               <span className="option-name">{rightLabel}</span>
            </label>
          </div>

          {/* Question text input */}
          <RichTextInput
            id="newQuestionText"
            data-testid="new-question-text-input"
            placeholder="Type your question"
            value={newQuestionText}
            onChange={setNewQuestionText}
          />

          {/* Tag input with multi-tag support */}
          <div style={{ marginBottom: '8px' }}>
            <label data-testid="tag-input-label" style={{ display: 'block', fontSize: '12px', fontWeight: '600', marginBottom: '4px', color: '#4b5563' }}>
              Tags (press Enter or comma to add):
            </label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
              {newTags.map((tag, idx) => (
                <span
                  key={idx}
                  data-testid={`selected-tag-${idx}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '4px 8px',
                    background: '#dbeafe',
                    color: '#1e40af',
                    borderRadius: '12px',
                    fontSize: '12px',
                    fontWeight: '500'
                  }}
                >
                  {tag}
                  <button
                    type="button"
                    data-testid={`remove-tag-button-${idx}`}
                    onClick={() => setNewTags(prev => prev.filter((_, i) => i !== idx))}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#1e40af',
                      cursor: 'pointer',
                      fontSize: '14px',
                      lineHeight: 1,
                      padding: 0
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <input
              id="newTag"
              data-testid="new-tag-input"
              placeholder="Type tag and press Enter..."
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ',') {
                  e.preventDefault();
                  const tagValue = newTag.trim().replace(/,$/, '');
                  if (tagValue && !newTags.includes(tagValue)) {
                    setNewTags(prev => [...prev, tagValue]);
                    setNewTag('');
                  }
                }
              }}
              style={{ width: '100%', padding: '6px', borderRadius: '4px', border: '1px solid #d1d5db' }}
            />
          </div>

          {/* Evidence section */}
          <div style={{ marginTop: '12px', padding: '12px', background: '#f0f9ff', borderRadius: '6px', border: '1px solid #bae6fd' }} data-testid="evidence-section">
            <label data-testid="evidence-label" style={{ display: 'block', fontSize: '14px', fontWeight: '600', marginBottom: '8px', color: '#0c4a6e' }}>
              Evidence (optional):
            </label>

            {/* File upload */}
            <div style={{ marginBottom: '12px' }}>
              <input
                type="file"
                data-testid="new-question-file-input"
                accept="image/*,video/*,audio/*,.pdf,.doc,.docx"
                multiple
                onChange={(e) => {
                  const newFiles = Array.from(e.target.files);
                  if (newFiles.length > 0) {
                    setNewQuestionFiles(prev => [...prev, ...newFiles]);
                  }
                  // Reset the input so the same file can be selected again if needed
                  e.target.value = '';
                }}
                style={{ marginBottom: '4px' }}
              />
              <div data-testid="new-question-file-accept-text" style={{ fontSize: '12px', color: '#6b7280', marginBottom: '8px' }}>
                Accepted: Images, Videos, Audio, PDF, Documents
              </div>

              {/* Display selected files */}
              {newQuestionFiles.length > 0 && (
                <div style={{ marginTop: '8px' }}>
                  {newQuestionFiles.map((file, idx) => (
                    <div key={idx} data-testid={`new-question-file-item-${idx}`} style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '6px 8px',
                      background: '#fff',
                      borderRadius: '4px',
                      marginBottom: '4px',
                      border: '1px solid #e0f2fe'
                    }}>
                      <span data-testid={`new-question-file-icon-${idx}`} style={{ fontSize: '16px' }}>📎</span>
                      <span data-testid={`new-question-file-name-${idx}`} style={{ flex: 1, fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {file.name} ({(file.size / 1024).toFixed(1)} KB)
                      </span>
                      <button
                        type="button"
                        data-testid={`new-question-file-remove-${idx}`}
                        onClick={() => setNewQuestionFiles(prev => prev.filter((_, i) => i !== idx))}
                        style={{
                          background: '#ef4444',
                          color: 'white',
                          border: 'none',
                          borderRadius: '4px',
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: '12px'
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* URL input */}
            <div>
              <div style={{ display: 'flex', gap: '4px', marginBottom: '4px' }}>
                <input
                  type="text"
                  data-testid="new-question-url-input"
                  placeholder="Paste URL evidence (e.g., YouTube, articles, sources)"
                  value={newQuestionUrlInput}
                  onChange={(e) => setNewQuestionUrlInput(e.target.value)}
                  onKeyPress={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (newQuestionUrlInput.trim()) {
                        setNewQuestionUrls(prev => [...prev, normalizeUrl(newQuestionUrlInput.trim())]);
                        setNewQuestionUrlInput('');
                      }
                    }
                  }}
                  style={{ flex: 1, padding: '6px', borderRadius: '4px', border: '1px solid #cbd5e1' }}
                />
                <button
                  type="button"
                  data-testid="new-question-add-url-button"
                  onClick={() => {
                    if (newQuestionUrlInput.trim()) {
                      setNewQuestionUrls(prev => [...prev, normalizeUrl(newQuestionUrlInput.trim())]);
                      setNewQuestionUrlInput('');
                    }
                  }}
                  style={{
                    background: '#2563eb',
                    color: 'white',
                    border: 'none',
                    borderRadius: '4px',
                    padding: '6px 12px',
                    cursor: 'pointer',
                    fontSize: '13px',
                    whiteSpace: 'nowrap'
                  }}
                >
                  Add URL
                </button>
              </div>

              {/* Display added URLs */}
              {newQuestionUrls.length > 0 && (
                <div style={{ marginTop: '8px' }}>
                   {newQuestionUrls.map((url, idx) => (
                     <div key={idx} data-testid={`new-question-url-item-${idx}`} style={{
                       display: 'flex',
                       alignItems: 'center',
                       gap: '8px',
                       padding: '6px 8px',
                       background: '#fff',
                       borderRadius: '4px',
                       marginBottom: '4px',
                       border: '1px solid #e0f2fe'
                     }}>
                       <span data-testid={`new-question-url-icon-${idx}`} style={{ fontSize: '16px' }}>🔗</span>
                       <span data-testid={`new-question-url-text-${idx}`} style={{ flex: 1, fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#2563eb' }}>
                         {url}
                       </span>
                       <button
                         type="button"
                         data-testid={`new-question-url-remove-${idx}`}
                         onClick={() => setNewQuestionUrls(prev => prev.filter((_, i) => i !== idx))}
                         style={{
                           background: '#ef4444',
                           color: 'white',
                           border: 'none',
                           borderRadius: '4px',
                           padding: '2px 8px',
                           cursor: 'pointer',
                           fontSize: '12px'
                         }}
                       >
                         Remove
                       </button>
                     </div>
                   ))}
                </div>
              )}
            </div>
          </div>

          {/* Submit button */}
          <button
            className="btn primary"
            data-testid="add-question-submit-button"
            onClick={addNewQuestion}
            disabled={isSubmittingQuestion}
            style={{ marginTop: '8px' }}
          >
            {isSubmittingQuestion ? 'Checking question…' : 'Add Question'}
          </button>
          <p
            role="status"
            aria-live="polite"
            data-testid="ai-validation-status"
            style={{
              marginTop: '8px',
              color: aiStatus.status === 'available' ? '#166534' : '#92400e',
              fontSize: '13px'
            }}
          >
            {aiStatus.status === 'available'
              ? `AI models available (${aiStatus.chatModel} + ${aiStatus.embeddingModel}).`
              : aiStatus.status === 'disabled'
                ? 'AI checks are disabled. Posts can still be submitted without them.'
                : aiStatus.status === 'checking'
                  ? 'Checking AI service availability…'
                  : 'AI checks are currently unavailable. Posts can still be submitted without them.'}
          </p>
          {isSubmittingQuestion && (
            <p className="validation-wait-message" role="status" aria-live="polite" data-testid="question-validation-status" style={{ marginTop: '8px', color: '#1d4ed8', fontSize: '14px' }}>
              Please wait while we check for duplicate content, review language, and correct spelling and grammar.
            </p>
          )}
        </div>
      </div>
    </>
  );
};

export default App;
