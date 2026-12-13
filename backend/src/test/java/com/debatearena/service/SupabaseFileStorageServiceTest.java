package com.debatearena.service;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.util.ReflectionTestUtils;

import java.net.InetSocketAddress;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SupabaseFileStorageServiceTest {
    private HttpServer server;

    @AfterEach
    void stopServer() {
        if (server != null) {
            server.stop(0);
        }
    }

    @Test
    void uploadAndDeleteUseSecretKeyOnlyInApiKeyHeader() throws Exception {
        CopyOnWriteArrayList<String> apiKeyHeaders = new CopyOnWriteArrayList<>();
        CopyOnWriteArrayList<String> authorizationHeaders = new CopyOnWriteArrayList<>();
        AtomicReference<String> requestMethod = new AtomicReference<>();
        AtomicInteger uploadRequests = new AtomicInteger();

        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            apiKeyHeaders.add(exchange.getRequestHeaders().getFirst("apikey"));
            String authorization = exchange.getRequestHeaders().getFirst("Authorization");
            authorizationHeaders.add(authorization == null ? "" : authorization);
            requestMethod.set(exchange.getRequestMethod());
            exchange.getRequestBody().readAllBytes();
            int status = "POST".equals(requestMethod.get()) && uploadRequests.getAndIncrement() == 0
                    ? 404
                    : 200;
            exchange.sendResponseHeaders(status, -1);
            exchange.close();
        });
        server.start();

        String secretKey = "sb_secret_test";
        SupabaseFileStorageService storageService = new SupabaseFileStorageService();
        ReflectionTestUtils.setField(storageService, "supabaseUrl",
                "http://127.0.0.1:" + server.getAddress().getPort());
        ReflectionTestUtils.setField(storageService, "secretKey", secretKey);
        ReflectionTestUtils.setField(storageService, "bucket", "attachments");

        MockMultipartFile file = new MockMultipartFile(
                "file", "evidence.png", "image/png", new byte[]{1, 2, 3});
        String uploadedUrl = storageService.uploadFile(file, "attachments");

        assertEquals("POST", requestMethod.get());
        assertEquals(2, uploadRequests.get());
        assertEquals(2, apiKeyHeaders.size());
        assertTrue(apiKeyHeaders.stream().allMatch(secretKey::equals));
        assertTrue(authorizationHeaders.stream().allMatch(String::isEmpty));
        assertTrue(uploadedUrl.startsWith("http://127.0.0.1:"));
        assertTrue(uploadedUrl.contains("/storage/v1/object/public/attachments/"));

        storageService.deleteFile(uploadedUrl);

        assertEquals("DELETE", requestMethod.get());
        assertEquals(3, apiKeyHeaders.size());
        assertEquals(secretKey, apiKeyHeaders.get(2));
        assertTrue(authorizationHeaders.get(2).isEmpty());
    }
}
