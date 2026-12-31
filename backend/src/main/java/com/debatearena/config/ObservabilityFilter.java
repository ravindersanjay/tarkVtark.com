package com.debatearena.config;

import com.debatearena.model.ObservabilityEvent;
import com.debatearena.repository.ObservabilityEventRepository;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Locale;
import java.util.UUID;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
@RequiredArgsConstructor
public class ObservabilityFilter extends OncePerRequestFilter {
    private final ObservabilityEventRepository repository;

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {

        String suppliedCorrelationId = request.getHeader("X-Correlation-ID");
        String correlationId = isSafeCorrelationId(suppliedCorrelationId)
                ? suppliedCorrelationId
                : UUID.randomUUID().toString();
        MDC.put("correlationId", correlationId);
        response.setHeader("X-Correlation-ID", correlationId);

        long startedAt = System.nanoTime();
        try {
            filterChain.doFilter(request, response);
        } finally {
            long durationMs = (System.nanoTime() - startedAt) / 1_000_000;
            record(request, response, correlationId, durationMs);
            MDC.clear();
        }
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        return path == null
                || path.startsWith("/actuator")
                || path.contains("/observability")
                || path.matches(".*\\.(css|js|png|jpg|jpeg|gif|svg|ico|woff2?)$");
    }

    private void record(
            HttpServletRequest request,
            HttpServletResponse response,
            String correlationId,
            long durationMs) {
        try {
            String path = request.getRequestURI();
            int queryStart = path.indexOf('?');
            if (queryStart >= 0) {
                path = path.substring(0, queryStart);
            }

            int status = response.getStatus();
            String severity = status >= 500 ? "ERROR" : status >= 400 ? "WARN" : "INFO";
            String method = request.getMethod();
            String category = categorize(path, method, status);

            ObservabilityEvent event = new ObservabilityEvent();
            event.setCorrelationId(correlationId);
            event.setMethod(method);
            event.setPath(truncate(path, 500));
            event.setStatusCode(status);
            event.setDurationMs(durationMs);
            event.setSeverity(severity);
            event.setCategory(category);
            event.setActor(hasBearerAuthorization(request) ? "authenticated" : "anonymous");
            event.setClientIp(truncate(clientIp(request), 64));
            event.setUserAgent(truncate(request.getHeader("User-Agent"), 255));
            if (status >= 400) {
                event.setErrorSummary(truncate("HTTP " + status, 500));
            }
            repository.save(event);
        } catch (Exception ignored) {
            // Observability must never make the application request fail.
        }
    }

    private static String categorize(String path, String method, int status) {
        String lowerPath = path.toLowerCase(Locale.ROOT);
        if (status >= 500) return "SERVER_ERROR";
        if (status >= 400) return "CLIENT_ERROR";
        if (lowerPath.contains("/ai/") || lowerPath.contains("/ollama")) return "AI";
        if (lowerPath.contains("/admin/login")) return "AUTH";
        if (lowerPath.contains("/auth/")) return "AUTH";
        if (lowerPath.contains("/admin/")) return "ADMIN";
        if (!"GET".equalsIgnoreCase(method)) return "WRITE";
        return "READ";
    }

    private static boolean hasBearerAuthorization(HttpServletRequest request) {
        String authorization = request.getHeader("Authorization");
        return authorization != null && authorization.regionMatches(true, 0, "Bearer ", 0, 7);
    }

    private static String clientIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        return request.getRemoteAddr();
    }

    private static boolean isSafeCorrelationId(String value) {
        return value != null && value.matches("[A-Za-z0-9_.:-]{1,36}");
    }

    private static String truncate(String value, int maxLength) {
        if (value == null) return null;
        return value.length() <= maxLength ? value : value.substring(0, maxLength);
    }
}
