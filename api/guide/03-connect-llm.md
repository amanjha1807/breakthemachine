# Connect your LLM
link: #/models

## What Connect your LLM is
words: add my own model feature custom llm integrate apna model jodna what is use case
**Connect your LLM** is the page where you add your own AI model. After that you can run every test on it, compare it with others, use it as an AI judge, or use it to power this guide.

Use it when you are building something with an LLM and want to know where it breaks.

Example: you use Llama on Groq for your app. You connect it once, then run Safety and Instruction robustness on it before you release.

Only you can see and use the models you connect. You can connect up to 10.

## How to connect a model step by step
words: steps how to add model api key groq gemini openai configure setup kaise jode connect karna
1. Open **Connect your LLM** in the menu, right below Overview.
2. **Where does your model run?** Choose the provider, for example Groq or Google Gemini.
3. **Give access.** Paste your API key. A link shows where to create one.
4. **Choose the model.** Click "See available models" and pick one, or type its exact name. You can also give it a display name.
5. Click **Test and connect**. The app asks the model one short question. If it answers, the model is saved.

Then click **Start testing**, or ask me "Run the reasoning test on my model".

You can also do this in the AI guide's chat: say "Connect a new LLM" and the same form opens there.

## Supported providers
words: groq gemini openrouter openai claude anthropic mistral deepseek ollama lm studio which providers free compatible huggingface azure other service
These are filled in already:

- **Groq**: has a free plan
- **Google Gemini**: has a free plan
- **OpenRouter**: many models, some free
- **OpenAI**, **Anthropic Claude**, **Mistral**, **DeepSeek**
- **Ollama** and **LM Studio**: models on your own computer

**Another service** lets you type any address, as long as the service is OpenAI-compatible. The address usually starts with https:// and ends in /v1.

A model that has no OpenAI-compatible API cannot be connected directly. You would need a small server in front of it that offers one.

## Free models to start with
words: free api key no cost cheapest groq gemini openrouter bina paise muft
**Groq** and **Google Gemini** have free plans, and OpenRouter lists some free models. Create a key at console.groq.com/keys or aistudio.google.com/apikey and paste it on the Connect your LLM page.

Free plans limit how many requests you can make each minute and each day. The limits change, so check them with the provider. Start with 5 to 10 questions per test to make them last.

**Ollama** and **LM Studio** are free without such limits, because the model runs on your own computer.

## Models on your own computer
words: ollama lm studio local model localhost offline private 11434 1234 run locally
If BreakTheMachine runs on the same computer, you can test a model in **Ollama** or **LM Studio**:

1. Start Ollama or LM Studio and download a model there.
2. On **Connect your LLM**, choose Ollama or LM Studio. No API key is needed.
3. Click "See available models" and pick one.

The usual addresses are http://localhost:11434/v1 for Ollama and http://localhost:1234/v1 for LM Studio.

On a public server these two choices are hidden, because the server cannot reach your computer and must not reach its own private network.

## Is my API key safe
words: security privacy key stored encrypted secret leak aes trust secure safe hai
- The key is stored encrypted (AES-256-GCM) and is never shown again, not even in part.
- Only you can use the models you connect.
- The key is sent only to the address you connected.
- Public addresses must use https://, so the key is encrypted on its way.
- The encryption depends on the server's JWT_SECRET setting. If it changes, connect the model again.

You can remove a model at any time. Its finished results are kept.

## Change or remove a model
words: edit delete update key rename disconnect remove limit 10 models
A connected model cannot be edited. To change its key, name or address, click **Remove**, click again to confirm, and connect it again.

Results of finished runs are kept. Runs that are still waiting for the removed model will fail.

You can connect up to 10 models. If you reach the limit, remove one first.

## Problems when connecting a model
words: error not connected 401 403 404 429 invalid key model not found timeout cannot connect failed troubleshooting
- **API key rejected (401)**: the key is wrong or incomplete. Copy it again.
- **Access refused (403)**: your key may not include this model.
- **Model not found (404)**: check the exact model name, or pick it from the list. Providers also retire old models.
- **Rate limit (429)**: you made too many requests. The model is still saved; try again later.
- **Nothing is running at that address**: start Ollama or LM Studio first.
- **The address must start with https://**: use the provider's secure address.
- **The list could not be loaded**: some services offer no list. Type the model name yourself.
- **Test answer was empty**: the model is reachable but wrote nothing. Try a small run first.
