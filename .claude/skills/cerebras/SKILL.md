---
name: Cerebras Inference
description: Use this to write code to call an LLM using LiteLLM and OpenRouter with the Cerebras inference provider
---

# Calling an LLM via Cerebras

These instructions allow you write code to call an LLM with Cerebras specified as the inference provider.  
This method uses LiteLLM and OpenRouter.

## Setup

The OPENROUTER_API_KEY must be set in the .env file and loaded in as an environment variable.  

The uv project must include litellm and pydantic.
`uv add litellm pydantic`

## Code snippets

Use code like these examples in order to use Cerebras.

### Imports and constants

```python
from litellm import completion
# The "openrouter/" prefix is required for LiteLLM to route via OpenRouter.
# gpt-oss-120b is served by Cerebras on OpenRouter (Gemma models are not).
MODEL = "openrouter/openai/gpt-oss-120b"
# Pin to Cerebras (no fallback) and only use endpoints that support every parameter sent,
# so Structured Outputs schemas are enforced.
EXTRA_BODY = {"provider": {"order": ["cerebras"], "allow_fallbacks": False, "require_parameters": True}}
```

### Code to call via Cerebras for a text response

```python
response = completion(model=MODEL, messages=messages, reasoning_effort="low", extra_body=EXTRA_BODY)
result = response.choices[0].message.content
```

### Code to call via Cerebras for a Structured Outputs response

```python
response = completion(model=MODEL, messages=messages, response_format=MyBaseModelSubclass, reasoning_effort="low", extra_body=EXTRA_BODY)
result = response.choices[0].message.content
result_as_object = MyBaseModelSubclass.model_validate_json(result)
```