package com.debatearena.controller;

import com.debatearena.model.ObservabilityEvent;
import com.debatearena.repository.ObservabilityEventRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/admin/observability")
@RequiredArgsConstructor
public class ObservabilityController {
    private final ObservabilityEventRepository repository;

    @GetMapping("/events")
    public Page<ObservabilityEvent> getEvents(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "100") int size,
            @RequestParam(required = false) String severity,
            @RequestParam(required = false) String category) {

        int boundedSize = Math.max(1, Math.min(size, 500));
        PageRequest pageable = PageRequest.of(
                Math.max(0, page),
                boundedSize,
                Sort.by(Sort.Direction.DESC, "createdAt"));

        if (severity != null && !severity.isBlank()) {
            return repository.findBySeverityIgnoreCase(severity, pageable);
        }
        if (category != null && !category.isBlank()) {
            return repository.findByCategoryIgnoreCase(category, pageable);
        }
        return repository.findAll(pageable);
    }

    @GetMapping("/summary")
    public Map<String, Object> getSummary() {
        long total = repository.count();
        long errors = repository.countBySeverityIgnoreCase("ERROR");
        long warnings = repository.countBySeverityIgnoreCase("WARN");
        long serverFailures = repository.countByStatusCodeGreaterThanEqual(500);
        return Map.of(
                "totalEvents", total,
                "errors", errors,
                "warnings", warnings,
                "serverFailures", serverFailures);
    }

    @GetMapping("/correlation/{correlationId}")
    public ResponseEntity<?> getByCorrelation(
            @org.springframework.web.bind.annotation.PathVariable String correlationId) {
        return ResponseEntity.ok(repository.findAll(
                org.springframework.data.domain.PageRequest.of(0, 500,
                        Sort.by(Sort.Direction.DESC, "createdAt"))
        ).stream().filter(event -> correlationId.equals(event.getCorrelationId())).toList());
    }
}
