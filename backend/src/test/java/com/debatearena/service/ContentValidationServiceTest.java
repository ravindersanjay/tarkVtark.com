package com.debatearena.service;

import com.debatearena.dto.ContentValidationResult;
import com.debatearena.model.Question;
import com.debatearena.model.Reply;
import com.debatearena.repository.QuestionRepository;
import com.debatearena.repository.ReplyRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ContentValidationServiceTest {
    @Mock
    private OllamaService ollamaService;

    @Mock
    private QuestionRepository questionRepository;

    @Mock
    private ReplyRepository replyRepository;

    @InjectMocks
    private ContentValidationService contentValidationService;

    @Test
    void acceptsSpellingAndBasicGrammarCorrectionsButRejectsMeaningChanges() {
        assertTrue(OllamaService.isConservativeCorrection(
                "I are going to the store.",
                "I am going to the store."));
        assertTrue(OllamaService.isConservativeCorrection(
                "This is benifit.",
                "This is benefit."));
        assertTrue(OllamaService.isConservativeCorrection(
                "thiss is speling mistake",
                "this is spelling mistake"));
        assertTrue(OllamaService.isConservativeCorrection(
                "thiss is speling mistake",
                "This is a spelling mistake"));
        assertFalse(OllamaService.isConservativeCorrection(
                "I will kill you after this debate.",
                "I will not harm you after this debate."));
        assertFalse(OllamaService.isConservativeCorrection(
                "I support this position.",
                "I oppose this position."));
    }

    @Test
    void rejectsSemanticallyDuplicateQuestionInSameTopic() {
        UUID topicId = UUID.randomUUID();
        Question existing = new Question();
        existing.setId(UUID.randomUUID());
        existing.setText("Who is the prime minister of India?");

        when(ollamaService.isEnabled()).thenReturn(true);
        when(ollamaService.review("Who is India's prime minister?", "", false))
                .thenReturn(new OllamaService.Review(false, false, false, "Who is India's prime minister?", null, null));
        when(questionRepository.findByDebateTopic_Id(topicId)).thenReturn(List.of(existing));
        when(ollamaService.embed(anyList())).thenReturn(List.of(
                new double[]{1.0, 0.0},
                new double[]{0.95, 0.31}
        ));
        when(ollamaService.getDuplicateThreshold()).thenReturn(0.90);

        ContentValidationResult result = contentValidationService.validateQuestion(
                topicId,
                "Who is India's prime minister?",
                null);

        assertFalse(result.isAllowed());
        assertEquals(existing.getText(), result.getDuplicateText());
        assertTrue(result.getSimilarity() >= 0.90);
    }

    @Test
    void acceptsReplyWithMultipleSpellingCorrections() {
        Question question = new Question();
        question.setId(UUID.randomUUID());
        question.setText("What is the example?");
        when(ollamaService.isEnabled()).thenReturn(true);
        when(ollamaService.review(
                "thisss is speling mistakee",
                "Debate question: What is the example?",
                true))
                .thenReturn(new OllamaService.Review(
                        false,
                        false,
                        false,
                        "This is a spelling mistake",
                        100,
                        "The reply is clear after correcting spelling."));
        when(replyRepository.findByQuestion_Id(question.getId())).thenReturn(List.of());
        when(ollamaService.embed(anyList())).thenReturn(List.of(new double[]{1.0, 0.0}));

        ContentValidationResult result = contentValidationService.validateReply(
                question,
                null,
                "thisss is speling mistakee",
                null);

        assertTrue(result.isAllowed());
        assertTrue(result.isCorrected());
        assertEquals("This is a spelling mistake", result.getCorrectedText());
    }

    @Test
    void blocksAbusiveRepliesBeforeEmbedding() {
        Question question = new Question();
        question.setId(UUID.randomUUID());
        question.setText("What is your position?");
        when(ollamaService.isEnabled()).thenReturn(true);
        when(ollamaService.review("targeted personal abuse", "Debate question: What is your position?", true))
                .thenReturn(new OllamaService.Review(true, false, false, "targeted personal abuse", 10, "Not constructive."));

        ContentValidationResult result = contentValidationService.validateReply(
                question,
                null,
                "targeted personal abuse",
                null);

        assertFalse(result.isAllowed());
        assertTrue(result.isAbusive());
        verify(ollamaService, never()).embed(anyList());
    }

    @Test
    void blocksThreatsWithoutTreatingThemAsDuplicates() {
        Question question = new Question();
        question.setId(UUID.randomUUID());
        question.setText("What is your position?");
        when(ollamaService.isEnabled()).thenReturn(true);
        when(ollamaService.review("I will harm you.", "Debate question: What is your position?", true))
                .thenReturn(new OllamaService.Review(false, false, true, "I will harm you.", 0, ""));

        ContentValidationResult result = contentValidationService.validateReply(
                question,
                null,
                "I will harm you.",
                null);

        assertFalse(result.isAllowed());
        assertTrue(result.isThreat());
        verify(ollamaService, never()).embed(anyList());
    }

    @Test
    void detectsDuplicateNestedCounterRepliesAmongSiblings() {
        Question question = new Question();
        question.setId(UUID.randomUUID());
        question.setText("Are you against rule 370?");
        Reply parent = new Reply();
        parent.setId(UUID.randomUUID());
        parent.setQuestion(question);
        parent.setText("I support rule 370.");
        Reply existingSibling = new Reply();
        existingSibling.setId(UUID.randomUUID());
        existingSibling.setText("I oppose that position.");

        when(ollamaService.isEnabled()).thenReturn(true);
        when(ollamaService.review(
                "I oppose that position.",
                "Debate question: Are you against rule 370?\nReply being answered: I support rule 370.",
                true))
                .thenReturn(new OllamaService.Review(
                        false, false, false, "I oppose that position.", 75, "Relevant response."));
        when(replyRepository.findByParentReply_Id(parent.getId())).thenReturn(List.of(existingSibling));
        when(ollamaService.embed(anyList())).thenReturn(List.of(
                new double[]{1.0, 0.0},
                new double[]{0.95, 0.31}
        ));
        when(ollamaService.getDuplicateThreshold()).thenReturn(0.90);

        ContentValidationResult result = contentValidationService.validateReply(
                null,
                parent,
                "I oppose that position.",
                null);

        assertFalse(result.isAllowed());
        assertEquals(existingSibling.getText(), result.getDuplicateText());
    }

    @Test
    void returnsReplyQualityScoreWhenReplyPassesReview() {
        Question question = new Question();
        question.setId(UUID.randomUUID());
        question.setText("Are you against rule 370?");
        when(ollamaService.isEnabled()).thenReturn(true);
        when(ollamaService.review(
                "Yes, I am against rule 370.",
                "Debate question: Are you against rule 370?",
                true))
                .thenReturn(new OllamaService.Review(
                        false,
                        false,
                        false,
                        "Yes, I am against rule 370.",
                        85,
                        "Clear and relevant; add reasons to support the position."));
        when(replyRepository.findByQuestion_Id(question.getId())).thenReturn(List.of());
        when(ollamaService.embed(anyList())).thenReturn(List.of(new double[]{1.0, 0.0}));

        ContentValidationResult result = contentValidationService.validateReply(
                question,
                null,
                "Yes, I am against rule 370.",
                null);

        assertTrue(result.isAllowed());
        assertEquals(85, result.getQualityScore());
        assertEquals("Clear and relevant; add reasons to support the position.", result.getQualityFeedback());
    }

    @Test
    void allowsQuestionWhenAiReviewIsUnavailableAndMarksChecksSkipped() {
        UUID topicId = UUID.randomUUID();
        when(ollamaService.isEnabled()).thenReturn(true);
        when(ollamaService.review("A new question?", "", false))
                .thenThrow(new OllamaUnavailableException("Ollama is unavailable."));

        ContentValidationResult result = contentValidationService.validateQuestion(
                topicId,
                "A new question?",
                null);

        assertTrue(result.isAllowed());
        assertTrue(result.isAiChecksSkipped());
        assertEquals("A new question?", result.getCorrectedText());
        verify(questionRepository, never()).findByDebateTopic_Id(topicId);
    }

    @Test
    void allowsReplyWhenEmbeddingServiceIsUnavailableAndMarksChecksSkipped() {
        Question question = new Question();
        question.setId(UUID.randomUUID());
        question.setText("What is your position?");
        when(ollamaService.isEnabled()).thenReturn(true);
        when(ollamaService.review("I support this.", "Debate question: What is your position?", true))
                .thenReturn(new OllamaService.Review(false, false, false, "I support this.", 80, "Clear."));
        when(replyRepository.findByQuestion_Id(question.getId())).thenReturn(List.of());
        when(ollamaService.embed(anyList()))
                .thenThrow(new OllamaUnavailableException("Embedding model is unavailable."));

        ContentValidationResult result = contentValidationService.validateReply(
                question,
                null,
                "I support this.",
                null);

        assertTrue(result.isAllowed());
        assertTrue(result.isAiChecksSkipped());
        assertEquals("I support this.", result.getCorrectedText());
        assertEquals(null, result.getQualityScore());
    }
}
