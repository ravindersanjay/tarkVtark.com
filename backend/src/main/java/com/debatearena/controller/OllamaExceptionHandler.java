package com.debatearena.controller;

import com.debatearena.service.OllamaUnavailableException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.Map;

@RestControllerAdvice
public class OllamaExceptionHandler {
    @ExceptionHandler(OllamaUnavailableException.class)
    public ResponseEntity<Map<String, String>> handleOllamaUnavailable(OllamaUnavailableException exception) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(Map.of("message", exception.getMessage()));
    }
}
