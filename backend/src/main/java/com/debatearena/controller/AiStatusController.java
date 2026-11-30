package com.debatearena.controller;

import com.debatearena.service.OllamaService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/ai")
@RequiredArgsConstructor
public class AiStatusController {
    private final OllamaService ollamaService;

    @GetMapping("/status")
    public Map<String, Object> getStatus() {
        return ollamaService.getStatus();
    }
}
