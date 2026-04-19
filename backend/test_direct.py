import os
from dotenv import load_dotenv
from google import genai

load_dotenv()
api_key = os.getenv("GOOGLE_API_KEY")
print(f"Key ends with: {api_key[-6:]}")

client = genai.Client(api_key=api_key)
response = client.models.generate_content(
    model="gemini-2.5-flash",  # YAHAN CHANGE KARO
    contents="Say hello in one word"
)
print(response.text)