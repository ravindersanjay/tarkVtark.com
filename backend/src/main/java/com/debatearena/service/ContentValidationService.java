package com.debatearena.service;

import com.debatearena.dto.ContentValidationResult;
import com.debatearena.model.Question;
import com.debatearena.model.Reply;
import com.debatearena.repository.QuestionRepository;
import com.debatearena.repository.ReplyRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import lombok.extern.slf4j.Slf4j;

@Service
@RequiredArgsConstructor
@Slf4j
public class ContentValidationService {
    private final OllamaService ollamaService;
    private final QuestionRepository questionRepository;
    private final ReplyRepository replyRepository;

    public ContentValidationResult validateQuestion(UUID topicId, String text, UUID excludedQuestionId) {
        String plainText = plainText(text);
        if (plainText.isBlank()) {
            return invalidInput("Question cannot be empty.", text);
        }
        if (!ollamaService.isEnabled()) {
            return skipped(plainText);
        }
        try {
            OllamaService.Review review = ollamaService.review(plainText, "", false);
            ContentValidationResult result = toResult(review, plainText);
            if (!result.isAllowed()) {
                return result;
            }

            List<PostCandidate> candidates = questionRepository.findByDebateTopic_Id(topicId).stream()
                    .filter(question -> !question.getId().equals(excludedQuestionId))
                    .map(question -> new PostCandidate(question.getId(), plainText(question.getText())))
                    .toList();
            return findDuplicate(result, review.correctedText(), candidates);
        } catch (OllamaUnavailableException exception) {
            return skippedAfterFailure(plainText, exception);
        }
    }

    public ContentValidationResult validateReply(
            Question question,
            Reply parentReply,
            String text,
            UUID excludedReplyId) {
        String plainText = plainText(text);
        if (plainText.isBlank()) {
            return invalidInput("Reply cannot be empty.", text);
        }
        if (!ollamaService.isEnabled()) {
            return skipped(plainText);
        }

        try {
            Question rootQuestion = question != null ? question : findRootQuestion(parentReply);
            String context = "Debate question: " + plainText(rootQuestion.getText());
            if (parentReply != null) {
                context += "\nReply being answered: " + plainText(parentReply.getText());
            }
            OllamaService.Review review = ollamaService.review(plainText, context, true);
            ContentValidationResult result = toResult(review, plainText);
            if (!result.isAllowed()) {
                return result;
            }

            List<Reply> siblings = question != null
                    ? replyRepository.findByQuestion_Id(question.getId())
                    : replyRepository.findByParentReply_Id(parentReply.getId());
            List<PostCandidate> candidates = siblings.stream()
                    .filter(reply -> !reply.getId().equals(excludedReplyId))
                    .map(reply -> new PostCandidate(reply.getId(), plainText(reply.getText())))
                    .toList();
            return findDuplicate(result, review.correctedText(), candidates);
        } catch (OllamaUnavailableException exception) {
            return skippedAfterFailure(plainText, exception);
        }
    }

    private ContentValidationResult skippedAfterFailure(String text, OllamaUnavailableException exception) {
        log.warn("AI validation failed; allowing post without AI checks: {}", exception.getMessage());
        return skipped(text);
    }

    private ContentValidationResult skipped(String text) {
        ContentValidationResult result = new ContentValidationResult();
        result.setAllowed(true);
        result.setCorrectedText(text);
        result.setAiChecksSkipped(true);
        return result;
    }

    private ContentValidationResult findDuplicate(
            ContentValidationResult result,
            String checkedText,
            List<PostCandidate> candidates) {
        List<PostCandidate> nonEmptyCandidates = candidates.stream()
                .filter(candidate -> !candidate.text().isBlank())
                .toList();
        List<String> texts = new ArrayList<>();
        texts.add(checkedText);
        nonEmptyCandidates.forEach(candidate -> texts.add(candidate.text()));
        List<double[]> embeddings = ollamaService.embed(texts);
        if (embeddings.isEmpty()) {
            result.setAllowed(true);
            return result;
        }

        double[] submittedEmbedding = embeddings.get(0);
        for (int i = 0; i < nonEmptyCandidates.size(); i++) {
            double similarity = OllamaService.cosineSimilarity(submittedEmbedding, embeddings.get(i + 1));
            if (similarity >= ollamaService.getDuplicateThreshold()) {
                result.setAllowed(false);
                result.setDuplicateText(nonEmptyCandidates.get(i).text());
                result.setSimilarity(similarity);
                result.setMessage("This post is too similar to existing content. Please add a distinct question or reply.");
                return result;
            }
        }
        result.setAllowed(true);
        return result;
    }

    private ContentValidationResult toResult(OllamaService.Review review, String originalText) {
        ContentValidationResult result = new ContentValidationResult();
        result.setAbusive(review.abusive());
        result.setSexuallyExplicit(review.sexuallyExplicit());
        result.setThreat(review.threat());
        result.setCorrectedText(review.correctedText());
        result.setCorrected(!review.correctedText().equals(originalText));
        result.setQualityScore(review.qualityScore());
        result.setQualityFeedback(review.qualityFeedback());
        result.setAllowed(!(review.abusive() || review.sexuallyExplicit() || review.threat()));
        if (!result.isAllowed()) {
            List<String> categories = new ArrayList<>();
            if (review.abusive()) categories.add("abusive language");
            if (review.sexuallyExplicit()) categories.add("sexually explicit language");
            if (review.threat()) categories.add("threatening language");
            result.setMessage("Please revise this post before submitting. Detected: " + String.join(", ", categories) + ".");
        }
        return result;
    }

    private ContentValidationResult invalidInput(String message, String text) {
        ContentValidationResult result = new ContentValidationResult();
        result.setAllowed(false);
        result.setMessage(message);
        result.setCorrectedText(text == null ? "" : text);
        return result;
    }

    private Question findRootQuestion(Reply reply) {
        Reply current = reply;
        while (current.getQuestion() == null) {
            current = current.getParentReply();
            if (current == null) {
                throw new IllegalArgumentException("The reply thread has no root question.");
            }
        }
        return current.getQuestion();
    }

    private static String plainText(String text) {
        if (text == null) {
            return "";
        }
        return org.springframework.web.util.HtmlUtils.htmlUnescape(
                text.replaceAll("(?i)<br\\s*/?>", " ")
                        .replaceAll("(?i)</(p|div|li|h[1-6])>", " ")
                        .replaceAll("<[^>]*>", " "))
                .replaceAll("\\s+", " ")
                .trim();
    }

    private record PostCandidate(UUID id, String text) {
    }
}
