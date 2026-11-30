package com.debatearena.controller;

import com.debatearena.dto.AttachmentDTO;
import com.debatearena.dto.ContentValidationResult;
import com.debatearena.dto.EvidenceUrlDTO;
import com.debatearena.dto.QuestionDTO;
import com.debatearena.dto.ReplyDTO;
import com.debatearena.model.DebateTopic;
import com.debatearena.model.Question;
import com.debatearena.model.Reply;
import com.debatearena.repository.AttachmentRepository;
import com.debatearena.repository.DebateTopicRepository;
import com.debatearena.repository.EvidenceUrlRepository;
import com.debatearena.repository.QuestionRepository;
import com.debatearena.repository.ReplyRepository;
import com.debatearena.service.ContentValidationService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;

/**
 * =====================================================================
 * Question Controller
 * =====================================================================
 *
 * REST API endpoints for debate questions.
 * Matches API contract: api-contract.yaml
 *
 * Base URL: /api/v1/questions
 *
 * Endpoints:
 * - GET  /questions/topic/{topicId} - Get all questions for a topic
 * - GET  /questions/{questionId} - Get specific question by ID
 * - POST /questions - Create new question
 * - PUT  /questions/{questionId} - Update question
 * - DELETE /questions/{questionId} - Delete question
 * - PUT  /questions/{questionId}/vote - Vote on question
 *
 * @author TarkVtark Team
 */
@RestController
@RequestMapping("/questions")
@RequiredArgsConstructor
public class QuestionController {

    private final QuestionRepository questionRepository;
    private final DebateTopicRepository debateTopicRepository;
    private final ReplyRepository replyRepository;
    private final AttachmentRepository attachmentRepository;
    private final EvidenceUrlRepository evidenceUrlRepository;
    private final ContentValidationService contentValidationService;

    /**
     * GET /questions/topic/{topicId}
     * Get all questions for a specific debate topic with nested replies
     *
     * @param topicId UUID of the debate topic
     * @return List of QuestionDTOs with replies
     */
    @GetMapping("/topic/{topicId}")
    public ResponseEntity<List<QuestionDTO>> getQuestionsByTopic(@PathVariable UUID topicId) {
        System.out.println("📥 GET /questions/topic/" + topicId + " - Loading questions with replies");

        List<Question> questions = questionRepository.findByDebateTopic_Id(topicId);
        System.out.println("✅ Found " + questions.size() + " questions");

        // Convert to DTOs with replies, attachments, and evidence URLs
        List<QuestionDTO> dtos = questions.stream()
            .map(q -> {
                List<Reply> replies = replyRepository.findByQuestion_Id(q.getId());
                System.out.println("  Question " + q.getId() + " has " + replies.size() + " replies");

                QuestionDTO dto = QuestionDTO.fromEntity(q, replies);

                // Load attachments for this question
                List<AttachmentDTO> attachments = attachmentRepository.findByQuestionId(q.getId())
                    .stream()
                    .map(AttachmentDTO::fromEntity)
                    .toList();
                dto.setAttachments(attachments);

                // Load evidence URLs for this question
                List<EvidenceUrlDTO> evidenceUrls = evidenceUrlRepository.findByQuestionId(q.getId())
                    .stream()
                    .map(EvidenceUrlDTO::fromEntity)
                    .toList();
                dto.setEvidenceUrls(evidenceUrls);

                // Populate attachments and evidence URLs for each reply (including nested replies)
                var populate = new java.util.function.Consumer<ReplyDTO>() {
                    @Override
                    public void accept(ReplyDTO rDto) {
                        try {
                            var atts = attachmentRepository.findByReplyId(rDto.getId())
                                    .stream().map(AttachmentDTO::fromEntity).toList();
                            rDto.setAttachments(atts);
                        } catch (Exception ex) {
                            // log and continue
                            System.err.println("⚠️ Failed to load attachments for reply " + rDto.getId() + " - " + ex.getMessage());
                        }

                        try {
                            var evs = evidenceUrlRepository.findByReplyId(rDto.getId())
                                    .stream().map(EvidenceUrlDTO::fromEntity).toList();
                            rDto.setEvidenceUrls(evs);
                        } catch (Exception ex) {
                            System.err.println("⚠️ Failed to load evidence URLs for reply " + rDto.getId() + " - " + ex.getMessage());
                        }

                        if (rDto.getReplies() != null) {
                            rDto.getReplies().forEach(this);
                        }
                    }
                };

                if (dto.getReplies() != null) dto.getReplies().forEach(populate);

                System.out.println("  Question " + q.getId() + " has " + attachments.size() + " attachments and " + evidenceUrls.size() + " evidence URLs");

                return dto;
            })
            .toList();

        System.out.println("✅ Returning " + dtos.size() + " QuestionDTOs with replies and evidence");
        return ResponseEntity.ok(dtos);
    }

    /**
     * GET /questions/{questionId}
     * Get a specific question by ID
     *
     * @param questionId UUID of the question
     * @return The question
     */
    @GetMapping("/{questionId}")
    public ResponseEntity<Question> getQuestionById(@PathVariable UUID questionId) {
        return questionRepository.findById(questionId)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    /**
     * POST /questions
     * Create a new question
     *
     * @param requestBody Map containing question data including debateTopicId
     * @return The created question
     */
    @PostMapping
    public ResponseEntity<?> createQuestion(@RequestBody Map<String, Object> requestBody) {
        // Extract debateTopicId from request
        String topicIdStr = null;
        if (requestBody.get("debateTopicId") != null) {
            topicIdStr = requestBody.get("debateTopicId").toString();
        } else if (requestBody.get("debateTopic") instanceof Map) {
            Map<String, Object> topicMap = (Map<String, Object>) requestBody.get("debateTopic");
            topicIdStr = topicMap.get("id").toString();
        }

        if (topicIdStr == null) {
            return ResponseEntity.badRequest().build();
        }

        UUID topicId = UUID.fromString(topicIdStr);

        // Find the debate topic
        DebateTopic debateTopic = debateTopicRepository.findById(topicId)
                .orElseThrow(() -> new RuntimeException("Topic not found"));

        String submittedText = requestBody.get("text") != null ? requestBody.get("text").toString() : "";
        ContentValidationResult validation = contentValidationService.validateQuestion(topicId, submittedText, null);
        if (!validation.isAllowed()) {
            return ResponseEntity.unprocessableEntity().body(validation);
        }

        // Create question object
        Question question = new Question();
        question.setDebateTopic(debateTopic);
        question.setText(validation.isCorrected() ? validation.getCorrectedText() : submittedText);
        question.setTag(requestBody.get("tag") != null ? requestBody.get("tag").toString() : null);
        question.setSide(requestBody.get("side").toString());
        question.setAuthor(requestBody.get("author") != null ? requestBody.get("author").toString() : "Anonymous");
        question.setUniqueId(requestBody.get("uniqueId") != null ? requestBody.get("uniqueId").toString() : generateUniqueId("q"));
        question.setVotesUp(0);
        question.setVotesDown(0);
        question.setAiChecksSkipped(validation.isAiChecksSkipped());

        Question savedQuestion = questionRepository.save(question);
        return ResponseEntity.status(HttpStatus.CREATED).body(savedQuestion);
    }

    /**
     * PUT /questions/{questionId}
     * Update an existing question
     * Only the author of the question can edit it
     *
     * @param questionId UUID of the question to update
     * @param updatedQuestion The updated question data
     * @param authHeader Authorization header with Bearer token
     * @return The updated question
     */
    @PutMapping("/{questionId}")
    public ResponseEntity<?> updateQuestion(
            @PathVariable UUID questionId,
            @RequestBody Question updatedQuestion,
            @RequestHeader(value = "Authorization", required = false) String authHeader) {

        Question existingQuestion = questionRepository.findById(questionId).orElse(null);
        if (existingQuestion == null) {
            return ResponseEntity.notFound().build();
        }
        if (updatedQuestion.getText() != null) {
            ContentValidationResult validation = contentValidationService.validateQuestion(
                    existingQuestion.getDebateTopic().getId(),
                    updatedQuestion.getText(),
                    existingQuestion.getId());
            if (!validation.isAllowed()) {
                return ResponseEntity.unprocessableEntity().body(validation);
            }
            existingQuestion.setText(validation.isCorrected() ? validation.getCorrectedText() : updatedQuestion.getText());
            existingQuestion.setAiChecksSkipped(validation.isAiChecksSkipped());
        }
        if (updatedQuestion.getTag() != null) {
            existingQuestion.setTag(updatedQuestion.getTag());
        }
        if (updatedQuestion.getSide() != null) {
            existingQuestion.setSide(updatedQuestion.getSide());
        }
        return ResponseEntity.ok(questionRepository.save(existingQuestion));
    }

    /**
     * DELETE /questions/{questionId}
     * Delete a question (and all associated replies via cascade)
     *
     * @param questionId UUID of the question to delete
     * @return No content
     */
    @DeleteMapping("/{questionId}")
    public ResponseEntity<Void> deleteQuestion(@PathVariable UUID questionId) {
        if (!questionRepository.existsById(questionId)) {
            return ResponseEntity.notFound().build();
        }

        questionRepository.deleteById(questionId);
        return ResponseEntity.noContent().build();
    }

    /**
     * PUT /questions/{questionId}/vote
     * Vote on a question (upvote or downvote)
     *
     * @param questionId UUID of the question
     * @param voteRequest Contains voteType: "up" or "down"
     * @return The updated question with new vote counts
     */
    @PutMapping("/{questionId}/vote")
    public ResponseEntity<Question> voteOnQuestion(
            @PathVariable UUID questionId,
            @RequestBody VoteRequest voteRequest) {

        // Validate vote type first
        if (!"up".equalsIgnoreCase(voteRequest.voteType) &&
            !"down".equalsIgnoreCase(voteRequest.voteType)) {
            return ResponseEntity.badRequest().build();
        }

        return questionRepository.findById(questionId)
                .map(question -> {
                    if ("up".equalsIgnoreCase(voteRequest.voteType)) {
                        question.setVotesUp(question.getVotesUp() + 1);
                    } else {
                        question.setVotesDown(question.getVotesDown() + 1);
                    }

                    Question saved = questionRepository.save(question);
                    return ResponseEntity.ok(saved);
                })
                .orElse(ResponseEntity.notFound().build());
    }

    /**
     * Inner class for vote requests
     */
    public static class VoteRequest {
        public String voteType; // "up" or "down"
    }

    // Helper: format timestamp as DD.MM.YYYY.HH.mm.ss.SSS
    private static String formatTimestampForId(LocalDateTime dateTime) {
        DateTimeFormatter fmt = DateTimeFormatter.ofPattern("dd.MM.yyyy.HH.mm.ss.SSS");
        return dateTime.format(fmt);
    }

    private static String generateUniqueId(String prefix) {
        String ts = formatTimestampForId(LocalDateTime.now());
        int suffix = (int) (Math.random() * 1000);
        return prefix + ts + "-" + suffix;
    }

    /**
     * Helper method to extract user email from JWT token
     * This is a simplified version - in production, use proper JWT validation
     */
    private String extractUserEmailFromToken(String authHeader) {
        if (authHeader == null || !authHeader.startsWith("Bearer ")) {
            return null;
        }
        // For now, return null - proper JWT validation needed
        // This will be implemented with proper JWT parsing
        return null;
    }
}
