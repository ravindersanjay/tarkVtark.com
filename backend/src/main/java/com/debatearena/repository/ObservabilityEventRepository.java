package com.debatearena.repository;

import com.debatearena.model.ObservabilityEvent;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface ObservabilityEventRepository extends JpaRepository<ObservabilityEvent, java.util.UUID> {
    Page<ObservabilityEvent> findBySeverityIgnoreCase(String severity, Pageable pageable);
    Page<ObservabilityEvent> findByCategoryIgnoreCase(String category, Pageable pageable);
    long countByStatusCodeGreaterThanEqual(int statusCode);
    long countBySeverityIgnoreCase(String severity);
}
