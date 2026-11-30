package com.debatearena.dto;

import lombok.Data;

@Data
public class ContentValidationResult {
    private boolean allowed;
    private String message;
    private String correctedText;
    private boolean corrected;
    private boolean abusive;
    private boolean sexuallyExplicit;
    private boolean threat;
    private boolean aiChecksSkipped;
    private Integer qualityScore;
    private String qualityFeedback;
    private String duplicateText;
    private Double similarity;
}
