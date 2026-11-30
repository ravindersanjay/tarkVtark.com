# Local Ollama content checks

The backend can use locally running Ollama models to review debate posts:

- `phi3:mini` checks targeted abuse, sexually explicit content, threats, spelling, and grammar. It also scores replies for relevance, clarity, and reasoning.
- `qwen3-embedding:0.6b` compares post meaning for duplicate detection.

Profanity alone and religious or political disagreement are explicitly allowed.

## Local setup

Make sure Ollama is running and both models are installed:

```powershell
ollama pull phi3:mini
ollama pull qwen3-embedding:0.6b
ollama list
```

By default, the backend uses `http://localhost:11434` and enables AI checks outside the `prod` profile. Override the defaults with:

```text
OLLAMA_ENABLED=true
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_CHAT_MODEL=phi3:mini
OLLAMA_EMBEDDING_MODEL=qwen3-embedding:0.6b
OLLAMA_DUPLICATE_THRESHOLD=0.90
```

Restart the backend after changing environment variables. The debate page polls `GET /api/v1/ai/status` every 30 seconds and indicates whether both configured models are available. If Ollama is unavailable or an AI check fails, the post is still saved without AI checks, spelling correction, duplicate detection, moderation, or reply quality scoring. The create response marks `aiChecksSkipped: true`, and the UI informs the user. Authentication, required fields, and database validation still apply.

## Existing local database

Reply quality scores are stored in the `replies` table. Apply [database-ai-validation-migration.sql](../../database-ai-validation-migration.sql) to an existing database before restarting the backend when Hibernate schema validation is enabled. Fresh databases created with [database-schema.sql](../../database-schema.sql) already include the new columns.

Question/reply embeddings are cached in backend memory and generated again on demand after a restart. Questions are compared within their debate topic; replies are compared with other direct replies to the same question or sibling replies to the same parent reply.

## Production

The `prod` Spring profile disables Ollama by default. To enable it in production, provision an always-on Ollama server reachable privately from the backend, set `OLLAMA_ENABLED=true` and point `OLLAMA_BASE_URL` to its private endpoint. Do not expose port `11434` publicly. Install both configured models on that server and apply the database migration before deploying the updated backend.

The reply quality score and its rank among sibling replies are displayed on the reply card. Scores are advisory; replies remain in their normal thread order.
