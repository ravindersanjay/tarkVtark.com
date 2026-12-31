import React, { useState, useEffect } from 'react';
import { toast } from 'react-toastify';
import '../styles/admin.css';
import { topicsAPI, questionsAPI, repliesAPI, adminAPI, contactAPI, filesAPI } from '../services/apiService.js';
import { sanitizeHtml } from '../utils/helpers.js';

const MESSAGES_KEY = 'contact_messages';
const REPORTS_KEY = 'reported_posts';

/**
 * AdminDashboard Component
 * Central hub for moderating all aspects of the debate application
 */
const AdminDashboard = ({ onLogout, onBackToSite, initialSection = 'debate' }) => {
  const [activeTab, setActiveTab] = useState(() => {
    // Map URL section to tab name
    const sectionToTab = {
      'debate': 'debates',
      'questions': 'questions',
      'analytics': 'analytics',
      'reports': 'reports',
      'faq': 'faq',
      'guidelines': 'guidelines',
      'messages': 'messages',
      'observability': 'observability'
    };
    return sectionToTab[initialSection] || 'debates';
  });
  const [topics, setTopics] = useState([]);
  const [messages, setMessages] = useState([]);
  const [reports, setReports] = useState([]);
  const [faqItems, setFaqItems] = useState([]);
  const [guidelines, setGuidelines] = useState([]);
  const [allQuestionsData, setAllQuestionsData] = useState([]); // Store all questions from all topics
  const [isLoading, setIsLoading] = useState(false);
  const [isAnalyticsLoading, setIsAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState(null);
  const [observabilityEvents, setObservabilityEvents] = useState([]);
  const [observabilitySummary, setObservabilitySummary] = useState(null);
  const [observabilityLoading, setObservabilityLoading] = useState(false);
  const [observabilitySeverity, setObservabilitySeverity] = useState('');
  const [observabilityCategory, setObservabilityCategory] = useState('');
  const [observabilityError, setObservabilityError] = useState('');

  // Edit states
  const [editingTopic, setEditingTopic] = useState(null);
  const [editingFaq, setEditingFaq] = useState(null);
  const [editingGuideline, setEditingGuideline] = useState(null);

  // Form states
  const [newFaq, setNewFaq] = useState({ q: '', a: '' });
  const [newGuideline, setNewGuideline] = useState('');

  // Load data on mount
  useEffect(() => {
    loadData();
  }, []);

  // Update URL when tab changes
  useEffect(() => {
    // Map tab name to URL section
    const tabToSection = {
      'debates': 'debate',
      'questions': 'questions',
      'analytics': 'analytics',
      'reports': 'reports',
      'faq': 'faq',
      'guidelines': 'guidelines',
      'messages': 'messages',
      'observability': 'observability'
    };
    const section = tabToSection[activeTab] || 'debate';
    window.history.replaceState({}, '', `/admin/${section}`);
  }, [activeTab]);

  const loadObservability = async (severity = observabilitySeverity, category = observabilityCategory) => {
    setObservabilityLoading(true);
    setObservabilityError('');
    try {
      const [events, summary] = await Promise.all([
        adminAPI.getObservabilityEvents({ severity, category, size: 100 }),
        adminAPI.getObservabilitySummary()
      ]);
      setObservabilityEvents(events.content || []);
      setObservabilitySummary(summary);
    } catch (err) {
      setObservabilityError(err.responseData?.message || err.message || 'Failed to load observability events');
    } finally {
      setObservabilityLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab !== 'observability') return;
    loadObservability();
    const intervalId = window.setInterval(() => loadObservability(), 30000);
    return () => window.clearInterval(intervalId);
  }, [activeTab]);

  // Load analytics data when switching to analytics tab
  useEffect(() => {
    if (activeTab === 'analytics') {
      setIsAnalyticsLoading(true);
      setAnalyticsError(null);
      console.log('Loading analytics data...');
      loadData().then(() => {
        console.log('Analytics data loaded successfully');
        setIsAnalyticsLoading(false);
      }).catch(err => {
        console.error('Failed to load analytics data:', err);
        setAnalyticsError('Failed to load analytics data');
        setIsAnalyticsLoading(false);
      });
    }
  }, [activeTab]);

  const loadData = async () => {
    // Load topics from backend API (store full objects, not just names)
    try {
      const topicsData = await topicsAPI.getAll();
      setTopics(topicsData); // Store full topic objects with IDs

      // Load all questions from all topics for analytics
      const allQuestions = [];
      for (const topic of topicsData) {
        try {
          const questions = await questionsAPI.getByTopic(topic.id);
          // Transform vote format and add topic info
          questions.forEach(q => {
            allQuestions.push({
              ...q,
              topic: topic.topic,
              topicId: topic.id,
              votes: {
                up: q.votesUp || 0,
                down: q.votesDown || 0
              }
            });
          });
        } catch (err) {
          console.error(`Failed to load questions for topic ${topic.topic}:`, err);
        }
      }
      setAllQuestionsData(allQuestions);
    } catch (err) {
      console.error('Failed to load topics from backend:', err);
      setTopics([]);
      setAllQuestionsData([]);
    }

    // Load contact messages from backend API
    try {
      const messagesData = await contactAPI.getAllMessages();
      setMessages(messagesData);
    } catch (err) {
      console.error('Failed to load contact messages from backend:', err);
      setMessages([]);
    }

    // Load reports (still from localStorage for now)
    const reportsData = localStorage.getItem(REPORTS_KEY);
    setReports(reportsData ? JSON.parse(reportsData) : []);

    // Load FAQ items (from localStorage or default)
    const faqData = localStorage.getItem('admin_faq_items');
    setFaqItems(faqData ? JSON.parse(faqData) : [
      { q: 'How do I add a new debate topic?', a: 'Go to the Home page and use the "Add Topic" form. Enter your topic in the format "X vs Y".' },
      { q: 'How do I participate in a debate?', a: 'Click on any debate topic to view and reply to questions and answers.' },
      { q: 'Can I report inappropriate content?', a: 'Yes, please use the Contact Us page to report any issues or inappropriate content.' },
      { q: 'How are replies organized?', a: 'Replies to answers can be promoted to new questions, creating a branching debate structure.' },
      { q: 'Is my data saved?', a: 'All debates and topics are saved in your browser local storage.' }
    ]);

    // Load guidelines from backend API (all guidelines including inactive)
    try {
      const guidelinesData = await adminAPI.getAllGuidelines();
      setGuidelines(guidelinesData);
    } catch (err) {
      console.error('Failed to load guidelines from backend:', err);
      setGuidelines([]);
    }
  };

  // Topic Management
  const deleteTopic = async (topicObj) => {
  const topicName = typeof topicObj === 'string' ? topicObj : topicObj.topic;
  const topicId = typeof topicObj === 'object' ? topicObj.id : null;

  console.log('Soft delete topic called with:', { topicObj, topicName, topicId });

  if (!topicId) {
    console.error('Cannot delete: Topic ID not found', topicObj);
    toast.error('Cannot delete: Topic ID not found');
    return;
  }

  if (window.confirm(`Archive debate "${topicName}"? This will hide it from users but keep data.`)) {
    try {
      console.log('Calling topicsAPI.update to set isActive false for ID:', topicId);
      await topicsAPI.update(topicId, {
        topic: topicObj.topic,
        leftLabel: topicObj.leftLabel,
        rightLabel: topicObj.rightLabel,
        description: topicObj.description || '',
        isActive: false
      });
      console.log('Topic archived successfully, reloading data...');
      await loadData();
      toast.success('Topic archived successfully!');
    } catch (err) {
      console.error('Failed to archive topic - Full error:', err);
      toast.error(`Failed to archive topic. Error: ${err.message || 'Please try again.'}`);
    }
  }
};

  const updateTopic = async (oldTopicObj, newTopicName) => {
    const topicId = typeof oldTopicObj === 'object' ? oldTopicObj.id : null;

    if (!topicId) {
      toast.error('Cannot update: Topic ID not found');
      return;
    }

    try {
      // Parse new topic name to extract labels
      const parts = newTopicName.split(/\s+vs\s+/i);
      const leftLabel = parts[0]?.trim() || oldTopicObj.leftLabel;
      const rightLabel = parts[1]?.trim() || oldTopicObj.rightLabel;

      // Update in backend
      await topicsAPI.update(topicId, {
        topic: newTopicName,
        leftLabel,
        rightLabel,
        description: oldTopicObj.description || '',
        isActive: oldTopicObj.isActive !== false
      });

      setEditingTopic(null);

      // Reload from backend to sync
      await loadData();

      toast.success('Topic updated successfully!');
    } catch (err) {
      console.error('Failed to update topic:', err);
      toast.error('Failed to update topic. Please try again.');
    }
  };

  // Question/Answer Management (from specific debate)
  const [selectedDebate, setSelectedDebate] = useState(null);
  const [selectedDebateTopic, setSelectedDebateTopic] = useState(null);
  const [debateQuestions, setDebateQuestions] = useState([]);

  const loadDebateData = async (topicObj) => {
    console.log('loadDebateData called with:', topicObj);
    setIsLoading(true);

    setSelectedDebate(topicObj.topic);
    setSelectedDebateTopic(topicObj);

    try {
      console.log('Fetching questions for topic ID:', topicObj.id);
      const questions = await questionsAPI.getByTopic(topicObj.id);
      console.log('Questions loaded:', questions);
      setDebateQuestions(questions || []);
    } catch (err) {
      console.error('Failed to load questions from backend - Full error:', err);
      console.error('Error message:', err.message);
      console.error('Error response:', err.response);
      setDebateQuestions([]);
      toast.error(`Failed to load questions. Error: ${err.message || 'Please check console for details.'}`);
    } finally {
      setIsLoading(false);
    }
  };


  const deleteQuestion = async (questionId) => {
    if (window.confirm('Delete this question and all its replies?')) {
      try {
        await questionsAPI.delete(questionId);
        await loadDebateData(selectedDebateTopic);
        await loadData(); // Reload to update reports
        toast.success('Question deleted successfully!');
      } catch (err) {
        console.error('Failed to delete question:', err);
        toast.error('Failed to delete question. Please try again.');
      }
    }
  };

  const deleteReply = async (replyId) => {
    if (window.confirm('Delete this reply and all its sub-replies?')) {
      try {
        await repliesAPI.delete(replyId);
        await loadDebateData(selectedDebateTopic);
        await loadData(); // Reload to update reports
        toast.success('Reply deleted successfully!');
      } catch (err) {
        console.error('Failed to delete reply:', err);
        toast.error('Failed to delete reply. Please try again.');
      }
    }
  };

  // Edit question/reply text
  const [editingPost, setEditingPost] = useState(null);
  const [editingPostTag, setEditingPostTag] = useState('');
  const [editingPostFiles, setEditingPostFiles] = useState([]);
  const [editingPostUrls, setEditingPostUrls] = useState([]);
  const [editingPostUrlInput, setEditingPostUrlInput] = useState('');

  const updatePost = async (postId, newText, newTag, isQuestion, originalPost, newFiles = [], newUrls = []) => {
    try {
      if (isQuestion) {
        // Update question - send complete object with all required fields
        await questionsAPI.update(postId, {
          text: newText,
          tag: newTag || originalPost.tag,
          side: originalPost.side,
          author: originalPost.author
        });

        // Upload new files
        for (const file of newFiles) {
          try {
            await filesAPI.upload(file, postId, null, 'Admin');
          } catch (err) {
            console.error('Failed to upload file:', file.name, err);
            toast.error(`Failed to upload ${file.name}`);
          }
        }

        // Add new URLs
        for (const url of newUrls) {
          try {
            await filesAPI.addEvidenceUrl(url, postId, null);
          } catch (err) {
            console.error('Failed to add URL:', url, err);
          }
        }
      } else {
        // Update reply - send complete object with all required fields
        await repliesAPI.update(postId, {
          text: newText,
          side: originalPost.side,
          author: originalPost.author
        });

        // Upload new files
        for (const file of newFiles) {
          try {
            await filesAPI.upload(file, null, postId, 'Admin');
          } catch (err) {
            console.error('Failed to upload file:', file.name, err);
            toast.error(`Failed to upload ${file.name}`);
          }
        }

        // Add new URLs
        for (const url of newUrls) {
          try {
            await filesAPI.addEvidenceUrl(url, null, postId);
          } catch (err) {
            console.error('Failed to add URL:', url, err);
          }
        }
      }

      await loadDebateData(selectedDebateTopic);
      setEditingPost(null);
      setEditingPostTag('');
      setEditingPostFiles([]);
      setEditingPostUrls([]);
      setEditingPostUrlInput('');
      toast.success('Updated successfully!');
    } catch (err) {
      console.error('Failed to update:', err);
      toast.error('Failed to update. Please try again.');
    }
  };

  const deleteAttachment = async (attachmentId) => {
    try {
      await filesAPI.delete(attachmentId);
      toast.success('Attachment deleted');
      // Update debateQuestions locally to remove the attachment without losing edit state
      setDebateQuestions(prevQuestions =>
        prevQuestions.map(question => ({
          ...question,
          attachments: (question.attachments || []).filter(att => att.id !== attachmentId),
          replies: (question.replies || []).map(reply => ({
            ...reply,
            attachments: (reply.attachments || []).filter(att => att.id !== attachmentId),
            replies: (reply.replies || []).map(subReply => ({
              ...subReply,
              attachments: (subReply.attachments || []).filter(att => att.id !== attachmentId)
            }))
          }))
        }))
      );
    } catch (err) {
      console.error('Failed to delete attachment:', err);
      toast.error('Failed to delete attachment');
    }
  };

  const deleteEvidenceUrl = async (urlId) => {
    try {
      await filesAPI.deleteEvidenceUrl(urlId);
      toast.success('URL deleted');
      // Update debateQuestions locally to remove the URL without losing edit state
      setDebateQuestions(prevQuestions =>
        prevQuestions.map(question => ({
          ...question,
          evidenceUrls: (question.evidenceUrls || []).filter(ev => ev.id !== urlId),
          replies: (question.replies || []).map(reply => ({
            ...reply,
            evidenceUrls: (reply.evidenceUrls || []).filter(ev => ev.id !== urlId),
            replies: (reply.replies || []).map(subReply => ({
              ...subReply,
              evidenceUrls: (subReply.evidenceUrls || []).filter(ev => ev.id !== urlId)
            }))
          }))
        }))
      );
    } catch (err) {
      console.error('Failed to delete URL:', err);
      toast.error('Failed to delete URL');
    }
  };

  // FAQ Management
  const saveFaqItems = (items) => {
    setFaqItems(items);
    localStorage.setItem('admin_faq_items', JSON.stringify(items));
  };

  const addFaq = () => {
    if (newFaq.q.trim() && newFaq.a.trim()) {
      saveFaqItems([...faqItems, { ...newFaq }]);
      setNewFaq({ q: '', a: '' });
      toast.success('FAQ added successfully!');
    }
  };

  const updateFaq = (index, updatedFaq) => {
    const updated = [...faqItems];
    updated[index] = updatedFaq;
    saveFaqItems(updated);
    setEditingFaq(null);
  };

  const deleteFaq = (index) => {
    if (window.confirm('Delete this FAQ item?')) {
      saveFaqItems(faqItems.filter((_, i) => i !== index));
      toast.success('FAQ deleted successfully!');
    }
  };

  // Guidelines Management - Using backend API
  const addGuideline = async () => {
    if (newGuideline.trim()) {
      try {
        await adminAPI.createGuideline(newGuideline.trim());
        setNewGuideline('');
        // Reload guidelines from backend
        await loadData();
        toast.success('Guideline added successfully!');
      } catch (err) {
        console.error('Failed to add guideline:', err);
        toast.error('Failed to add guideline. Please try again.');
      }
    }
  };

  const updateGuideline = async (index, text) => {
    const guideline = guidelines[index];
    if (!guideline.id) {
      toast.error('Cannot edit: Guideline ID not found');
      setEditingGuideline(null);
      return;
    }

    if (!text || !text.trim()) {
      toast.error('Guideline text cannot be empty');
      return;
    }

    try {
      await adminAPI.updateGuideline(guideline.id, { text: text.trim() });
      setEditingGuideline(null);
      // Reload guidelines from backend
      await loadData();
      toast.success('Guideline updated successfully!');
    } catch (err) {
      console.error('Failed to update guideline:', err);
      toast.error('Failed to update guideline. Please try again.');
    }
  };

  const deleteGuideline = async (index) => {
    const guideline = guidelines[index];
    if (!guideline.id) {
      toast.error('Cannot delete: Guideline ID not found');
      return;
    }

    if (window.confirm('Delete this guideline?')) {
      try {
        await adminAPI.deleteGuideline(guideline.id);
        // Reload guidelines from backend
        await loadData();
        toast.success('Guideline deleted successfully!');
      } catch (err) {
        console.error('Failed to delete guideline:', err);
        toast.error('Failed to delete guideline. Please try again.');
      }
    }
  };

  // Reports Management - Enhanced with aggregation
  const getAggregatedReports = () => {
    const aggregated = {};

    reports.forEach((report) => {
      const postId = report.postId;
      if (!aggregated[postId]) {
        aggregated[postId] = {
          postId: report.postId,
          postText: report.postText,
          reporters: [],
          reasons: [],
          firstReportDate: report.timestamp,
          totalCount: 0
        };
      }
      aggregated[postId].reporters.push({
        name: report.reporter,
        reason: report.reason,
        timestamp: report.timestamp
      });
      aggregated[postId].reasons.push(report.reason);
      aggregated[postId].totalCount++;
    });

    // Convert to array and sort by report count (highest first)
    return Object.values(aggregated).sort((a, b) => b.totalCount - a.totalCount);
  };

  const deleteReport = (index) => {
    const updated = reports.filter((_, i) => i !== index);
    setReports(updated);
    localStorage.setItem(REPORTS_KEY, JSON.stringify(updated));
  };

  const deleteAllReportsForPost = (postId) => {
    if (window.confirm('Dismiss all reports for this post?')) {
      const updated = reports.filter(r => r.postId !== postId);
      setReports(updated);
      localStorage.setItem(REPORTS_KEY, JSON.stringify(updated));
    }
  };

  const deleteReportedPost = (postId) => {
    if (window.confirm('Delete this reported post from all debates?')) {
      // Search through all debates and remove the post
      let found = false;
      topics.forEach(topic => {
        const storageKey = `debate_threads_${topic.replace(/\s+/g, '_')}`;
        const data = localStorage.getItem(storageKey);
        if (data) {
          const parsed = JSON.parse(data);
          const originalLength = JSON.stringify(parsed).length;

          // Remove from questions
          parsed.questions = parsed.questions.filter(q => q.uniqueId !== postId);

          // Remove from nested replies recursively
          const removeFromReplies = (items) => {
            return items.map(item => {
              if (item.replies && item.replies.length > 0) {
                item.replies = removeFromReplies(item.replies.filter(r => r.uniqueId !== postId));
              }
              return item;
            });
          };

          parsed.questions = removeFromReplies(parsed.questions);

          if (JSON.stringify(parsed).length !== originalLength) {
            localStorage.setItem(storageKey, JSON.stringify(parsed));
            found = true;
          }
        }
      });

      if (found) {
        // Remove all reports for this post
        deleteAllReportsForPost(postId);
        toast.success('Post deleted successfully from all debates.');
        loadData();
      } else {
        toast.error('Post not found in any debate.');
      }
    }
  };

  const warnReporters = (postId) => {
    const postReports = reports.filter(r => r.postId === postId);
    if (postReports.length > 0) {
      const reporterNames = [...new Set(postReports.map(r => r.reporter))].join(', ');
      toast.info(`Warning sent to: ${reporterNames}. Note: In production, this would send actual warnings to users.`);
    }
  };

  const editReportedPost = (postId) => {
    const newText = prompt('Enter new text for this post:');
    if (newText && newText.trim()) {
      let found = false;
      topics.forEach(topic => {
        const storageKey = `debate_threads_${topic.replace(/\s+/g, '_')}`;
        const data = localStorage.getItem(storageKey);
        if (data) {
          const parsed = JSON.parse(data);

          // Update in questions
          const updateInItems = (items) => {
            return items.map(item => {
              if (item.uniqueId === postId) {
                item.text = newText.trim();
                found = true;
              }
              if (item.replies && item.replies.length > 0) {
                item.replies = updateInItems(item.replies);
              }
              return item;
            });
          };

          parsed.questions = updateInItems(parsed.questions);

          if (found) {
            localStorage.setItem(storageKey, JSON.stringify(parsed));
          }
        }
      });

      if (found) {
        toast.success('Post edited successfully. Consider dismissing the reports.');
        loadData();
      } else {
        toast.error('Post not found in any debate.');
      }
    }
  };

  const clearAllReports = () => {
    if (window.confirm('Clear all reports?')) {
      setReports([]);
      localStorage.setItem(REPORTS_KEY, JSON.stringify([]));
    }
  };

  // Messages Management - Using backend API
  const deleteMessage = async (index) => {
    const message = messages[index];
    if (!message.id) {
      toast.error('Cannot delete: Message ID not found');
      return;
    }

    if (window.confirm('Delete this message?')) {
      try {
        await contactAPI.deleteMessage(message.id);
        // Reload messages from backend
        await loadData();
        toast.success('Message deleted successfully!');
      } catch (err) {
        console.error('Failed to delete message:', err);
        toast.error('Failed to delete message. Please try again.');
      }
    }
  };

  const clearAllMessages = async () => {
    if (window.confirm('Delete ALL contact messages? This cannot be undone!')) {
      try {
        // Delete all messages one by one
        for (const message of messages) {
          if (message.id) {
            await contactAPI.deleteMessage(message.id);
          }
        }
        // Reload messages from backend
        await loadData();
        toast.success('All messages deleted successfully!');
      } catch (err) {
        console.error('Failed to delete messages:', err);
        toast.error('Failed to delete messages. Please try again.');
      }
    }
  };

  const markMessageAsRead = async (index) => {
    const message = messages[index];
    if (!message.id) {
      toast.error('Cannot update: Message ID not found');
      return;
    }

    try {
      await contactAPI.markAsRead(message.id);
      // Reload messages from backend
      await loadData();
    } catch (err) {
      console.error('Failed to mark message as read:', err);
      toast.error('Failed to update message. Please try again.');
    }
  };

  const markMessageAsUnread = async (index) => {
    const message = messages[index];
    if (!message.id) {
      toast.error('Cannot update: Message ID not found');
      return;
    }

    try {
      await contactAPI.markAsUnread(message.id);
      // Reload messages from backend
      await loadData();
    } catch (err) {
      console.error('Failed to mark message as unread:', err);
      toast.error('Failed to update message. Please try again.');
    }
  };

  // Analytics - Top 10 Questions and Answers
  const getTop10Stats = () => {
    const allPosts = [];

    // Collect questions and answers from backend data
    const collectPosts = (items, topicName, isQuestion = false) => {
      items.forEach(item => {
        // Handle both old format (votes.up) and new format (votesUp)
        const votesUp = item.votes?.up || item.votesUp || 0;
        const votesDown = item.votes?.down || item.votesDown || 0;

        allPosts.push({
          ...item,
          topic: topicName,
          type: isQuestion ? 'question' : 'answer',
          totalLikes: votesUp,
          votes: {
            up: votesUp,
            down: votesDown
          }
        });

        // Recursively collect replies (answers)
        if (item.replies && item.replies.length > 0) {
          collectPosts(item.replies, topicName, false);
        }
      });
    };

    // Process backend data
    allQuestionsData.forEach(question => {
      collectPosts([question], question.topic, true);
    });

    // Also check localStorage for any legacy data
    topics.forEach(topicObj => {
      const topicName = topicObj.topic || topicObj;
      const storageKey = `debate_threads_${topicName.replace(/\s+/g, '_')}`;
      const data = localStorage.getItem(storageKey);

      if (data) {
        const parsed = JSON.parse(data);
        if (parsed.questions) {
          collectPosts(parsed.questions, topicName, true);
        }
      }
    });

    const questions = allPosts.filter(p => p.type === 'question')
      .sort((a, b) => b.totalLikes - a.totalLikes)
      .slice(0, 10);

    const answers = allPosts.filter(p => p.type === 'answer')
      .sort((a, b) => b.totalLikes - a.totalLikes)
      .slice(0, 10);

    return { questions, answers };
  };

  // Flatten all replies for display
  const flattenReplies = (replies, depth = 1) => {
    const result = [];
    replies.forEach(reply => {
      result.push({ ...reply, depth });
      if (reply.replies && reply.replies.length > 0) {
        result.push(...flattenReplies(reply.replies, depth + 1));
      }
    });
    return result;
  };

  return (
    <div className="admin-container">
      {/* Header */}
      <div className="admin-header">
        <h1>Admin Dashboard</h1>
        <div className="admin-header-actions">
          <button className="btn" onClick={onBackToSite}>Back to Site</button>
        </div>
      </div>

      {/* Tabs */}
      <div className="admin-tabs">
        <button
          className={`admin-tab ${activeTab === 'debates' ? 'active' : ''}`}
          onClick={() => setActiveTab('debates')}
        >
          Debates ({topics.length})
        </button>
        <button
          className={`admin-tab ${activeTab === 'questions' ? 'active' : ''}`}
          onClick={() => setActiveTab('questions')}
        >
          Questions & Answers
        </button>
        <button
          className={`admin-tab ${activeTab === 'analytics' ? 'active' : ''}`}
          onClick={() => setActiveTab('analytics')}
        >
          Top 10 Analytics
        </button>
        <button
          className={`admin-tab ${activeTab === 'reports' ? 'active' : ''}`}
          onClick={() => setActiveTab('reports')}
        >
          Reports ({reports.length})
        </button>
        <button
          className={`admin-tab ${activeTab === 'faq' ? 'active' : ''}`}
          onClick={() => setActiveTab('faq')}
        >
          FAQ ({faqItems.length})
        </button>
        <button
          className={`admin-tab ${activeTab === 'guidelines' ? 'active' : ''}`}
          onClick={() => setActiveTab('guidelines')}
        >
          Guidelines ({guidelines.length})
        </button>
        <button
          className={`admin-tab ${activeTab === 'messages' ? 'active' : ''}`}
          onClick={() => setActiveTab('messages')}
        >
          Messages ({messages.length})
        </button>
        <button
          className={`admin-tab ${activeTab === 'observability' ? 'active' : ''}`}
          onClick={() => setActiveTab('observability')}
          data-testid="admin-observability-tab"
        >
          Observability
        </button>
      </div>

      {/* Content */}
      <div className="admin-content">
        {activeTab === 'observability' && (
          <div className="admin-section" data-testid="observability-section">
            <h2>Observability</h2>
            <div style={{ display: 'flex', gap: '12px', marginBottom: '16px', flexWrap: 'wrap' }}>
              <button className="btn" onClick={() => loadObservability()} disabled={observabilityLoading}>
                {observabilityLoading ? 'Refreshing...' : 'Refresh'}
              </button>
              <select
                value={observabilitySeverity}
                onChange={(event) => {
                  const value = event.target.value;
                  setObservabilitySeverity(value);
                  loadObservability(value, observabilityCategory);
                }}
                aria-label="Filter by severity"
              >
                <option value="">All severities</option>
                <option value="INFO">INFO</option>
                <option value="WARN">WARN</option>
                <option value="ERROR">ERROR</option>
              </select>
              <select
                value={observabilityCategory}
                onChange={(event) => {
                  const value = event.target.value;
                  setObservabilityCategory(value);
                  loadObservability(observabilitySeverity, value);
                }}
                aria-label="Filter by category"
              >
                <option value="">All categories</option>
                <option value="READ">READ</option>
                <option value="WRITE">WRITE</option>
                <option value="AUTH">AUTH</option>
                <option value="ADMIN">ADMIN</option>
                <option value="AI">AI</option>
                <option value="CLIENT_ERROR">CLIENT_ERROR</option>
                <option value="SERVER_ERROR">SERVER_ERROR</option>
              </select>
              <button
                className="btn"
                onClick={() => {
                  const rows = [
                    ['Time', 'Correlation ID', 'Severity', 'Category', 'Method', 'Path', 'Status', 'Duration ms', 'Actor', 'Client IP'],
                    ...observabilityEvents.map(event => [
                      event.createdAt,
                      event.correlationId,
                      event.severity,
                      event.category,
                      event.method,
                      event.path,
                      event.statusCode,
                      event.durationMs,
                      event.actor,
                      event.clientIp
                    ])
                  ];
                  const csv = rows.map(row => row.map(value => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\n');
                  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
                  const link = document.createElement('a');
                  link.href = url;
                  link.download = `observability-events-${new Date().toISOString().slice(0, 10)}.csv`;
                  link.click();
                  URL.revokeObjectURL(url);
                }}
                disabled={observabilityEvents.length === 0}
              >
                Export CSV
              </button>
            </div>

            {observabilitySummary && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px', marginBottom: '16px' }}>
                <div className="admin-item"><strong>Total:</strong>&nbsp;{observabilitySummary.totalEvents}</div>
                <div className="admin-item"><strong>Warnings:</strong>&nbsp;{observabilitySummary.warnings}</div>
                <div className="admin-item"><strong>Errors:</strong>&nbsp;{observabilitySummary.errors}</div>
                <div className="admin-item"><strong>HTTP 5xx:</strong>&nbsp;{observabilitySummary.serverFailures}</div>
              </div>
            )}

            {observabilityError && <p style={{ color: '#b91c1c' }}>{observabilityError}</p>}
            {observabilityEvents.length === 0 && !observabilityLoading && (
              <p className="empty-state">No observability events found.</p>
            )}
            {observabilityEvents.length > 0 && (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                  <thead>
                    <tr>
                      {['Time', 'Correlation ID', 'Severity', 'Category', 'Request', 'Status', 'Duration', 'Actor'].map(header => (
                        <th key={header} style={{ textAlign: 'left', borderBottom: '1px solid #e5e7eb', padding: '8px' }}>{header}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {observabilityEvents.map(event => (
                      <tr key={event.id}>
                        <td style={{ padding: '8px', whiteSpace: 'nowrap' }}>{new Date(event.createdAt).toLocaleString()}</td>
                        <td style={{ padding: '8px', fontFamily: 'monospace' }} title={event.correlationId}>{event.correlationId}</td>
                        <td style={{ padding: '8px', color: event.severity === 'ERROR' ? '#b91c1c' : event.severity === 'WARN' ? '#b45309' : '#166534' }}>{event.severity}</td>
                        <td style={{ padding: '8px' }}>{event.category}</td>
                        <td style={{ padding: '8px' }}><strong>{event.method}</strong> {event.path}</td>
                        <td style={{ padding: '8px' }}>{event.statusCode}</td>
                        <td style={{ padding: '8px', whiteSpace: 'nowrap' }}>{event.durationMs} ms</td>
                        <td style={{ padding: '8px' }}>{event.actor}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
        {/* Debates Tab */}
        {activeTab === 'debates' && (
          <div className="admin-section">
            <h2>Manage Debate Topics</h2>
            <div className="admin-list">
              {topics.length === 0 ? (
                <p className="empty-state">No debate topics yet.</p>
              ) : (
                topics.map((topicObj, index) => (
                  <div key={topicObj.id || index} className="admin-item">
                    {editingTopic === topicObj.topic ? (
                      <div className="edit-form">
                        <input
                          type="text"
                          defaultValue={topicObj.topic}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              updateTopic(topicObj, e.target.value);
                            } else if (e.key === 'Escape') {
                              setEditingTopic(null);
                            }
                          }}
                          autoFocus
                          className="edit-input"
                        />
                        <button className="btn" onClick={() => setEditingTopic(null)}>Cancel</button>
                      </div>
                    ) : (
                      <>
                        <span className="item-text">{topicObj.topic}</span>
                        <div className="item-actions">
                          <button className="btn btn-small" onClick={() => setEditingTopic(topicObj.topic)}>Edit</button>
                          <button className="btn btn-small btn-danger" onClick={() => deleteTopic(topicObj)}>Delete</button>
                        </div>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Questions & Answers Tab */}
        {activeTab === 'questions' && (
          <div className="admin-section">
            <h2>Manage Questions & Answers</h2>
            {isLoading && (
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '20px',
                gap: '8px'
              }}>
                <div style={{
                  width: '32px',
                  height: '32px',
                  border: '3px solid #e5e7eb',
                  borderTop: '3px solid #3b82f6',
                  borderRadius: '50%',
                  animation: 'spin 1s linear infinite'
                }}></div>
                <div style={{ fontSize: '14px', color: '#6b7280', fontWeight: '500' }}>
                  Loading...
                </div>
              </div>
            )}
            {!selectedDebate ? (
              <div>
                <p>Select a debate to manage its questions and answers:</p>
                <div className="debate-selector">
                  {topics.map((topicObj, index) => (
                    <button
                      key={topicObj.id || index}
                      className="topic-btn"
                      onClick={() => loadDebateData(topicObj)}
                    >
                      {topicObj.topic}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div style={{ display: isLoading ? 'none' : 'block' }}>
                <div className="section-header">
                  <h3>{selectedDebate}</h3>
                  <button className="btn" onClick={() => setSelectedDebate(null)}>Back to Topics</button>
                </div>

                {debateQuestions.length === 0 ? (
                  <p className="empty-state">No questions in this debate yet.</p>
                ) : (
                <div className="questions-list">
                    {debateQuestions.map((question) => (
                      <div key={question.id} className="question-item">
                        <div className="question-header">
                          <span className="question-tag">[{question.tag}]</span>
                          <span className="question-author">{question.author}</span>
                          <span className="question-id">ID: {question.uniqueId}</span>
                        </div>

                        {/* Question Text - Editable */}
                        {editingPost === question.id ? (
                          <div className="edit-form">
                            <label style={{ display: 'block', marginBottom: '4px', fontWeight: '500' }}>Tags (comma-separated):</label>
                            <input
                              type="text"
                              defaultValue={question.tag || ''}
                              className="edit-input"
                              style={{ marginBottom: '8px', width: '100%', padding: '6px' }}
                              placeholder="e.g., politics, religion, history"
                              id={`edit-tag-${question.id}`}
                            />
                            <textarea
                              id={`edit-${question.id}`}
                              defaultValue={question.text}
                              className="edit-textarea"
                              rows="4"
                            />
                            
                            {/* Existing Attachments */}
                            {question.attachments && question.attachments.length > 0 && (
                              <div style={{ marginTop: '12px', padding: '8px', background: '#f9fafb', borderRadius: '4px' }}>
                                <label style={{ display: 'block', marginBottom: '6px', fontWeight: '500', fontSize: '13px' }}>Existing Attachments:</label>
                                {question.attachments.map((att, idx) => (
                                  <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 8px', background: '#fff', marginBottom: '4px', borderRadius: '4px', border: '1px solid #e5e7eb' }}>
                                    <span style={{ fontSize: '12px' }}>{att.fileName} ({(att.fileSize / 1024).toFixed(1)} KB)</span>
                                    <button
                                      type="button"
                                      className="btn btn-small btn-danger"
                                      onClick={() => deleteAttachment(att.id)}
                                      style={{ padding: '2px 8px', fontSize: '11px' }}
                                    >
                                      Delete
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* New File Upload */}
                            <div style={{ marginTop: '8px' }}>
                              <label style={{ display: 'block', marginBottom: '4px', fontWeight: '500', fontSize: '13px' }}>Add New Attachments:</label>
                              <input
                                type="file"
                                accept="image/*,video/*,audio/*,.pdf,.doc,.docx"
                                multiple
                                onChange={(e) => {
                                  const newFiles = Array.from(e.target.files);
                                  if (newFiles.length > 0) {
                                    setEditingPostFiles(prev => [...prev, ...newFiles]);
                                  }
                                  e.target.value = '';
                                }}
                              />
                              {editingPostFiles.length > 0 && (
                                <div style={{ marginTop: '4px', fontSize: '12px', color: '#6b7280' }}>
                                  {editingPostFiles.length} new file(s) selected
                                </div>
                              )}
                            </div>

                            {/* Existing URLs */}
                            {question.evidenceUrls && question.evidenceUrls.length > 0 && (
                              <div style={{ marginTop: '12px', padding: '8px', background: '#f9fafb', borderRadius: '4px' }}>
                                <label style={{ display: 'block', marginBottom: '6px', fontWeight: '500', fontSize: '13px' }}>Existing URLs:</label>
                                {question.evidenceUrls.map((ev, idx) => (
                                  <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 8px', background: '#fff', marginBottom: '4px', borderRadius: '4px', border: '1px solid #e5e7eb' }}>
                                    <a href={ev.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: '12px', color: '#2563eb', textDecoration: 'none' }}>{ev.url}</a>
                                    <button
                                      type="button"
                                      className="btn btn-small btn-danger"
                                      onClick={() => deleteEvidenceUrl(ev.id)}
                                      style={{ padding: '2px 8px', fontSize: '11px' }}
                                    >
                                      Delete
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* New URL Input */}
                            <div style={{ marginTop: '8px' }}>
                              <label style={{ display: 'block', marginBottom: '4px', fontWeight: '500', fontSize: '13px' }}>Add New URL:</label>
                              <div style={{ display: 'flex', gap: '8px' }}>
                                <input
                                  type="text"
                                  placeholder="https://example.com"
                                  value={editingPostUrlInput}
                                  onChange={(e) => setEditingPostUrlInput(e.target.value)}
                                  style={{ flex: 1, padding: '6px', borderRadius: '4px', border: '1px solid #d1d5db' }}
                                />
                                <button
                                  type="button"
                                  className="btn btn-small"
                                  onClick={() => {
                                    if (editingPostUrlInput.trim()) {
                                      setEditingPostUrls(prev => [...prev, editingPostUrlInput.trim()]);
                                      setEditingPostUrlInput('');
                                    }
                                  }}
                                  style={{ padding: '6px 12px' }}
                                >
                                  Add
                                </button>
                              </div>
                              {editingPostUrls.length > 0 && (
                                <div style={{ marginTop: '4px' }}>
                                  {editingPostUrls.map((url, idx) => (
                                    <div key={idx} style={{ fontSize: '12px', color: '#6b7280', marginBottom: '2px' }}>
                                      + {url}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            <div className="form-actions" style={{ marginTop: '12px' }}>
                              <button
                                className="btn btn-small"
                                onClick={() => {
                                  const newText = document.getElementById(`edit-${question.id}`).value;
                                  const newTag = document.getElementById(`edit-tag-${question.id}`).value;
                                  if (newText.trim()) {
                                    updatePost(question.id, newText.trim(), newTag.trim(), true, question, editingPostFiles, editingPostUrls);
                                  }
                                }}
                              >
                                Save
                              </button>
                              <button className="btn btn-small" onClick={() => {
                                setEditingPost(null);
                                setEditingPostFiles([]);
                                setEditingPostUrls([]);
                                setEditingPostUrlInput('');
                              }}>Cancel</button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="question-text" dangerouslySetInnerHTML={{ __html: sanitizeHtml(question.text) }} />
                            <div className="question-actions">
                              <button
                                className="btn btn-small"
                                onClick={() => setEditingPost(question.id)}
                              >
                                Edit
                              </button>
                              <button
                                className="btn btn-small btn-danger"
                                onClick={() => deleteQuestion(question.id)}
                              >
                                Delete
                              </button>
                            </div>
                          </>
                        )}

                        {/* Replies */}
                        {question.replies && question.replies.length > 0 && (
                          <div className="replies-section">
                            <h4>Replies ({question.replies.length})</h4>
                            {flattenReplies(question.replies).map((reply) => (
                              <div key={reply.id} className="reply-item" style={{ marginLeft: `${reply.depth * 20}px` }}>
                                <div className="reply-header">
                                  <span className="reply-author">{reply.author}</span>
                                  <span className="reply-id">ID: {reply.uniqueId}</span>
                                  {reply.depth > 1 && <span className="reply-depth">↳ Level {reply.depth}</span>}
                                </div>

                                {/* Reply Text - Editable */}
                                {editingPost === reply.id ? (
                                  <div className="edit-form">
                                    <textarea
                                      id={`edit-${reply.id}`}
                                      defaultValue={reply.text}
                                      className="edit-textarea"
                                      rows="3"
                                    />
                                    
                                    {/* Existing Attachments */}
                                    {reply.attachments && reply.attachments.length > 0 && (
                                      <div style={{ marginTop: '12px', padding: '8px', background: '#f9fafb', borderRadius: '4px' }}>
                                        <label style={{ display: 'block', marginBottom: '6px', fontWeight: '500', fontSize: '13px' }}>Existing Attachments:</label>
                                        {reply.attachments.map((att, idx) => (
                                          <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 8px', background: '#fff', marginBottom: '4px', borderRadius: '4px', border: '1px solid #e5e7eb' }}>
                                            <span style={{ fontSize: '12px' }}>{att.fileName} ({(att.fileSize / 1024).toFixed(1)} KB)</span>
                                            <button
                                              type="button"
                                              className="btn btn-small btn-danger"
                                              onClick={() => deleteAttachment(att.id)}
                                              style={{ padding: '2px 8px', fontSize: '11px' }}
                                            >
                                              Delete
                                            </button>
                                          </div>
                                        ))}
                                      </div>
                                    )}

                                    {/* New File Upload */}
                                    <div style={{ marginTop: '8px' }}>
                                      <label style={{ display: 'block', marginBottom: '4px', fontWeight: '500', fontSize: '13px' }}>Add New Attachments:</label>
                                      <input
                                        type="file"
                                        accept="image/*,video/*,audio/*,.pdf,.doc,.docx"
                                        multiple
                                        onChange={(e) => {
                                          const newFiles = Array.from(e.target.files);
                                          if (newFiles.length > 0) {
                                            setEditingPostFiles(prev => [...prev, ...newFiles]);
                                          }
                                          e.target.value = '';
                                        }}
                                      />
                                      {editingPostFiles.length > 0 && (
                                        <div style={{ marginTop: '4px', fontSize: '12px', color: '#6b7280' }}>
                                          {editingPostFiles.length} new file(s) selected
                                        </div>
                                      )}
                                    </div>

                                    {/* Existing URLs */}
                                    {reply.evidenceUrls && reply.evidenceUrls.length > 0 && (
                                      <div style={{ marginTop: '12px', padding: '8px', background: '#f9fafb', borderRadius: '4px' }}>
                                        <label style={{ display: 'block', marginBottom: '6px', fontWeight: '500', fontSize: '13px' }}>Existing URLs:</label>
                                        {reply.evidenceUrls.map((ev, idx) => (
                                          <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 8px', background: '#fff', marginBottom: '4px', borderRadius: '4px', border: '1px solid #e5e7eb' }}>
                                            <a href={ev.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: '12px', color: '#2563eb', textDecoration: 'none' }}>{ev.url}</a>
                                            <button
                                              type="button"
                                              className="btn btn-small btn-danger"
                                              onClick={() => deleteEvidenceUrl(ev.id)}
                                              style={{ padding: '2px 8px', fontSize: '11px' }}
                                            >
                                              Delete
                                            </button>
                                          </div>
                                        ))}
                                      </div>
                                    )}

                                    {/* New URL Input */}
                                    <div style={{ marginTop: '8px' }}>
                                      <label style={{ display: 'block', marginBottom: '4px', fontWeight: '500', fontSize: '13px' }}>Add New URL:</label>
                                      <div style={{ display: 'flex', gap: '8px' }}>
                                        <input
                                          type="text"
                                          placeholder="https://example.com"
                                          value={editingPostUrlInput}
                                          onChange={(e) => setEditingPostUrlInput(e.target.value)}
                                          style={{ flex: 1, padding: '6px', borderRadius: '4px', border: '1px solid #d1d5db' }}
                                        />
                                        <button
                                          type="button"
                                          className="btn btn-small"
                                          onClick={() => {
                                            if (editingPostUrlInput.trim()) {
                                              setEditingPostUrls(prev => [...prev, editingPostUrlInput.trim()]);
                                              setEditingPostUrlInput('');
                                            }
                                          }}
                                          style={{ padding: '6px 12px' }}
                                        >
                                          Add
                                        </button>
                                      </div>
                                      {editingPostUrls.length > 0 && (
                                        <div style={{ marginTop: '4px' }}>
                                          {editingPostUrls.map((url, idx) => (
                                            <div key={idx} style={{ fontSize: '12px', color: '#6b7280', marginBottom: '2px' }}>
                                              + {url}
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>

                                    <div className="form-actions" style={{ marginTop: '12px' }}>
                                      <button
                                        className="btn btn-small"
                                        onClick={() => {
                                          const newText = document.getElementById(`edit-${reply.id}`).value;
                                          if (newText.trim()) {
                                            updatePost(reply.id, newText.trim(), '', false, reply, editingPostFiles, editingPostUrls);
                                          }
                                        }}
                                      >
                                        Save
                                      </button>
                                      <button className="btn btn-small" onClick={() => {
                                        setEditingPost(null);
                                        setEditingPostFiles([]);
                                        setEditingPostUrls([]);
                                        setEditingPostUrlInput('');
                                      }}>Cancel</button>
                                    </div>
                                  </div>
                                ) : (
                                  <>
                                    <div className="reply-text" dangerouslySetInnerHTML={{ __html: sanitizeHtml(reply.text) }} />
                                    <div className="reply-actions">
                                      <button
                                        className="btn btn-small"
                                        onClick={() => setEditingPost(reply.id)}
                                      >
                                        Edit
                                      </button>
                                      <button
                                        className="btn btn-small btn-danger"
                                        onClick={() => deleteReply(reply.id)}
                                      >
                                        Delete
                                      </button>
                                    </div>
                                  </>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Reports Tab */}
        {activeTab === 'reports' && (
          <div className="admin-section">
            <h2>Reported Posts</h2>
            {reports.length > 0 && (
              <button className="btn btn-danger" onClick={clearAllReports}>Clear All</button>
            )}
            <div className="admin-list">
              {reports.length === 0 ? (
                <p className="empty-state">No reported posts.</p>
              ) : (
                getAggregatedReports().map((report, index) => (
                  <div key={index} className="admin-item report-item">
                    <div className="report-details">
                      <div><strong>Post ID:</strong> {report.postId}</div>
                      <div><strong>Reported by:</strong> {report.reporters.map(r => r.name).join(', ')}</div>
                      <div><strong>Reasons:</strong> {report.reasons.join(', ')}</div>
                      <div><strong>Date:</strong> {report.firstReportDate}</div>
                      <div><strong>Total Reports:</strong> {report.totalCount}</div>
                    </div>
                    <div className="report-actions">
                      <button className="btn btn-small" onClick={() => deleteAllReportsForPost(report.postId)}>Dismiss All</button>
                      <button className="btn btn-small" onClick={() => deleteReportedPost(report.postId)}>Delete Post</button>
                      <button className="btn btn-small" onClick={() => warnReporters(report.postId)}>Warn Reporters</button>
                      <button className="btn btn-small" onClick={() => editReportedPost(report.postId)}>Edit Post</button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* FAQ Tab */}
        {activeTab === 'faq' && (
          <div className="admin-section">
            <h2>Manage FAQ</h2>
            {/* Add New FAQ */}
            <div className="add-form">
              <h3>Add New FAQ</h3>
              <input
                type="text"
                placeholder="Question"
                value={newFaq.q}
                onChange={(e) => setNewFaq({ ...newFaq, q: e.target.value })}
                className="form-input"
              />
              <textarea
                placeholder="Answer"
                value={newFaq.a}
                onChange={(e) => setNewFaq({ ...newFaq, a: e.target.value })}
                className="form-textarea"
                rows="3"
              />
              <button className="add-btn" onClick={addFaq}>Add FAQ</button>
            </div>

            {/* FAQ List */}
            <div className="admin-list">
              {faqItems.map((faq, index) => (
                <div key={index} className="admin-item faq-item">
                  {editingFaq === index ? (
                    <div className="edit-form">
                      <input
                        type="text"
                        defaultValue={faq.q}
                        className="edit-input"
                        id={`faq-q-${index}`}
                      />
                      <textarea
                        defaultValue={faq.a}
                        className="edit-textarea"
                        rows="3"
                        id={`faq-a-${index}`}
                      />
                      <div className="form-actions">
                        <button
                          className="btn"
                          onClick={() => {
                            const q = document.getElementById(`faq-q-${index}`).value;
                            const a = document.getElementById(`faq-a-${index}`).value;
                            updateFaq(index, { q, a });
                          }}
                        >
                          Save
                        </button>
                        <button className="btn" onClick={() => setEditingFaq(null)}>Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="faq-content">
                        <div className="faq-q"><strong>Q:</strong> {faq.q}</div>
                        <div className="faq-a"><strong>A:</strong> {faq.a}</div>
                      </div>
                      <div className="item-actions">
                        <button className="btn btn-small" onClick={() => setEditingFaq(index)}>Edit</button>
                        <button className="btn btn-small btn-danger" onClick={() => deleteFaq(index)}>Delete</button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Guidelines Tab */}
        {activeTab === 'guidelines' && (
          <div className="admin-section">
            <h2>Manage Guidelines</h2>
            {/* Add New Guideline */}
            <div className="add-form">
              <h3>Add New Guideline</h3>
              <input
                type="text"
                placeholder="Enter guideline text"
                value={newGuideline}
                onChange={(e) => setNewGuideline(e.target.value)}
                className="form-input"
              />
              <button className="add-btn" onClick={addGuideline}>Add Guideline</button>
            </div>

            {/* Guidelines List */}
            <div className="admin-list">
              {guidelines.map((guideline, index) => (
                <div key={guideline.id || index} className="admin-item">
                  {editingGuideline === index ? (
                    <div className="edit-form">
                      <input
                        type="text"
                        defaultValue={typeof guideline === 'string' ? guideline : guideline.text}
                        className="edit-input"
                        id={`guideline-${index}`}
                      />
                      <div className="form-actions">
                        <button
                          className="btn"
                          onClick={() => {
                            const text = document.getElementById(`guideline-${index}`).value;
                            updateGuideline(index, text);
                          }}
                        >
                          Save
                        </button>
                        <button className="btn" onClick={() => setEditingGuideline(null)}>Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <span className="item-text">
                        {typeof guideline === 'string' ? guideline : guideline.text}
                        {guideline.isActive === false && <span style={{color: 'red', marginLeft: '10px'}}>(Inactive)</span>}
                      </span>
                      <div className="item-actions">
                        <button className="btn btn-small" onClick={() => setEditingGuideline(index)}>Edit</button>
                        <button className="btn btn-small btn-danger" onClick={() => deleteGuideline(index)}>Delete</button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Messages Tab */}
        {activeTab === 'messages' && (
          <div className="admin-section">
            <h2>Contact Messages</h2>
            {messages.length > 0 && (
              <button className="btn btn-danger" onClick={clearAllMessages}>Clear All</button>
            )}
            <div className="admin-list">
              {messages.length === 0 ? (
                <p className="empty-state">No messages received yet.</p>
              ) : (
                messages.map((message, index) => (
                  <div key={message.id || index} className="admin-item message-item">
                    <div className="message-details">
                      <div>
                        <strong>From:</strong> {message.name} ({message.email})
                        {message.isRead === false && <span style={{color: 'red', marginLeft: '10px', fontWeight: 'bold'}}>● UNREAD</span>}
                        {message.isRead === true && <span style={{color: 'green', marginLeft: '10px'}}>✓ Read</span>}
                      </div>
                      {message.subject && <div><strong>Subject:</strong> {message.subject}</div>}
                      <div><strong>Date:</strong> {new Date(message.createdAt).toLocaleString()}</div>
                      <div className="message-text"><strong>Message:</strong> {message.message}</div>
                    </div>
                    <div className="item-actions">
                      {message.isRead === false ? (
                        <button className="btn btn-small" onClick={() => markMessageAsRead(index)}>
                          Mark as Read
                        </button>
                      ) : (
                        <button className="btn btn-small" onClick={() => markMessageAsUnread(index)}>
                          Mark as Unread
                        </button>
                      )}
                      <button className="btn btn-small btn-danger" onClick={() => deleteMessage(index)}>
                        Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Analytics Tab - Top 10 Most Liked Questions and Answers */}
        {activeTab === 'analytics' && (
          <div className="admin-section">
            <h2>📊 Top 10 Analytics - Most Liked Content</h2>
            {isAnalyticsLoading && (
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '40px',
                gap: '12px'
              }}>
                <div style={{
                  width: '40px',
                  height: '40px',
                  border: '4px solid #e5e7eb',
                  borderTop: '4px solid #3b82f6',
                  borderRadius: '50%',
                  animation: 'spin 1s linear infinite'
                }}></div>
                <div style={{ fontSize: '16px', color: '#6b7280', fontWeight: '500' }}>
                  Loading analytics data...
                </div>
              </div>
            )}
            {analyticsError && (
              <div style={{
                padding: '20px',
                backgroundColor: '#fee2e2',
                border: '1px solid #ef4444',
                borderRadius: '8px',
                color: '#dc2626',
                textAlign: 'center'
              }}>
                {analyticsError}
                <button
                  className="btn"
                  onClick={() => {
                    setAnalyticsError(null);
                    setIsAnalyticsLoading(true);
                    loadData().then(() => setIsAnalyticsLoading(false));
                  }}
                  style={{ marginLeft: '10px' }}
                >
                  Retry
                </button>
              </div>
            )}
            {!isAnalyticsLoading && !analyticsError && (
              <div className="analytics-grid">
                {/* Top 10 Questions */}
                <div className="analytics-section">
                  <h3>🏆 Top 10 Questions</h3>
                  {(() => {
                    const stats = getTop10Stats();
                    return stats.questions.length === 0 ? (
                      <p className="empty-state">No questions available yet.</p>
                    ) : (
                      <div className="top-list">
                        {stats.questions.map((question, index) => (
                          <div key={index} className="top-item">
                            <div className="rank">{index + 1}</div>
                            <div className="top-content">
                              <div className="top-topic">{question.topic}</div>
                               <div className="top-text" dangerouslySetInnerHTML={{ __html: sanitizeHtml(question.text) }} />
                              <div className="top-meta">
                                <span className="top-author">By: {question.author}</span>
                                <span className="top-id">ID: {question.uniqueId}</span>
                                <span className="top-tag">[{question.tag}]</span>
                              </div>
                            </div>
                            <div className="top-likes">
                              <div className="likes-count">{question.totalLikes}</div>
                              <div className="likes-label">👍 Likes</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>

              {/* Top 10 Answers */}
              <div className="analytics-section">
                <h3>🏆 Top 10 Answers</h3>
                {(() => {
                  const stats = getTop10Stats();
                  return stats.answers.length === 0 ? (
                    <p className="empty-state">No answers available yet.</p>
                  ) : (
                    <div className="top-list">
                      {stats.answers.map((answer, index) => (
                        <div key={index} className="top-item">
                          <div className="rank">{index + 1}</div>
                          <div className="top-content">
                            <div className="top-topic">{answer.topic}</div>
                            <div className="top-text">{answer.text}</div>
                            <div className="top-meta">
                              <span className="top-author">By: {answer.author}</span>
                              <span className="top-id">ID: {answer.uniqueId}</span>
                            </div>
                          </div>
                          <div className="top-likes">
                            <div className="likes-count">{answer.totalLikes}</div>
                            <div className="likes-label">👍 Likes</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminDashboard;

