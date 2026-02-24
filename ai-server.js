import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import axios from "axios";
import dotenv from "dotenv";
import puppeteer from "puppeteer";
import * as cheerio from "cheerio";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

/* =========================
   CONFIG
========================= */

const PORT = process.env.PORT || 5000;
const AI_API_KEY = process.env.AI_API_KEY;
const MODEL = "gemini-2.5-flash";

const AI_API_URL =
  `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

/* =========================
   DATABASE
========================= */

mongoose.connect(process.env.MONGO_URL)
  .then(() => console.log("✅ MongoDB Connected"))
  .catch(err => console.log("❌ Mongo Error:", err.message));

mongoose.set("strictQuery", false);

const WebsiteSchema = new mongoose.Schema({
  url: String,
  title: String,
  description: String,
  predictedType: String,
  aiAnalysis: Object,
  createdAt: { type: Date, default: Date.now }
});

const Website = mongoose.model("Website", WebsiteSchema);

/* =========================
   AI ENGINE
========================= */

class AIEngine {

  static async callAI(prompt) {
    const response = await axios.post(
      `${AI_API_URL}?key=${AI_API_KEY}`,
      {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.6,
          maxOutputTokens: 2048
        }
      }
    );

    return response.data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  }

  static async callAIStable(prompt, maxRetries = 3) {
    let fullResponse = "";
    let currentPrompt = prompt;

    for (let i = 0; i < maxRetries; i++) {
      console.log(`AI attempt ${i + 1}/${maxRetries}`);
      
      const text = await this.callAI(currentPrompt);
      console.log(`AI response length: ${text.length}`);
      
      if (!text) {
        console.log("Empty AI response, retrying...");
        continue;
      }
      
      fullResponse += text;
      
      // Check if response looks complete
      if (this.isCompleteJSON(fullResponse)) {
        console.log("JSON appears complete, breaking");
        break;
      }
      
      // If response seems incomplete, prepare continuation prompt
      if (i < maxRetries - 1) {
        currentPrompt = `Continue the previous JSON response from exactly where it stopped. Do not repeat any content. Complete the JSON structure properly. Previous response ended with: "${fullResponse.slice(-100)}"`;
        console.log("Preparing continuation prompt...");
      }
    }

    console.log("Final response length:", fullResponse.length);
    return fullResponse;
  }

  static isCompleteJSON(text) {
    if (!text) return false;
    
    // Remove markdown formatting
    const cleanText = text.replace(/```json/g, '').replace(/```/g, '').trim();
    
    // Check if it starts and ends with braces
    if (!cleanText.startsWith('{') || !cleanText.endsWith('}')) {
      return false;
    }
    
    // Count braces to check if balanced
    let braceCount = 0;
    let inString = false;
    let escaped = false;
    
    for (let char of cleanText) {
      if (escaped) {
        escaped = false;
        continue;
      }
      
      if (char === '\\') {
        escaped = true;
        continue;
      }
      
      if (char === '"' && !escaped) {
        inString = !inString;
        continue;
      }
      
      if (!inString) {
        if (char === '{') braceCount++;
        else if (char === '}') braceCount--;
      }
    }
    
    return braceCount === 0;
  }

  static async fetchWebsite(url) {

    if (!url.startsWith("http")) {
      url = "https://" + url;
    }

    const browser = await puppeteer.launch({
      headless: "new",
      args: ["--no-sandbox", "--disable-setuid-sandbox"]
    });

    const page = await browser.newPage();

    await page.goto(url, {
      waitUntil: "networkidle2",
      timeout: 30000
    });

    const html = await page.content();
    await browser.close();

    const $ = cheerio.load(html);

    const title = $("title").text() || "No title found";
    const description =
      $('meta[name="description"]').attr("content") || "No description found";

    const bodyText = $("body").text().toLowerCase();

    let predictedType = "Static Website";

    if (bodyText.includes("cart") || bodyText.includes("checkout"))
      predictedType = "E-commerce";

    if (bodyText.includes("login") || bodyText.includes("dashboard"))
      predictedType = "SaaS / Web App";

    return { url, title, description, predictedType, bodyText };
  }

  static async analyzeWebsite(url) {

    const site = await this.fetchWebsite(url);

    const prompt = `You are a senior SaaS product analyst.

Analyze this website:

URL: ${site.url}
Title: ${site.title}
Description: ${site.description}
Content Preview: ${site.bodyText.substring(0, 2500)}

Respond ONLY with valid JSON. No explanations, no markdown formatting, no code blocks. Just pure JSON:

{
  "summary": "Provide a comprehensive summary of what this website does and its main purpose",
  "businessModel": "Describe the business model and how it generates value",
  "keyFeatures": ["List 3-5 key features found on the website"],
  "targetAudience": "Describe who this website is designed for",
  "strengths": ["List 2-3 strengths of the website"],
  "weaknesses": ["List 2-3 areas for improvement"],
  "seoScore": "Rate SEO as Excellent/Good/Fair/Poor",
  "uiUxScore": "Rate UI/UX as Excellent/Good/Fair/Poor", 
  "overallRating": "Rate overall as Excellent/Good/Fair/Poor"
}

Make sure the response is complete and properly formatted JSON.`;

    const aiText = await this.callAIStable(prompt);

    console.log("Raw AI Response:", aiText); // Debug log

    let parsed;

    try {
      // Remove any markdown code blocks and clean the response
      let cleanText = aiText
        .replace(/```json/g, '')
        .replace(/```/g, '')
        .trim();
      
      // Find JSON object in the response
      const jsonMatch = cleanText.match(/\{[\s\S]*\}/);
      let cleanJSON = jsonMatch ? jsonMatch[0] : cleanText;
      
      console.log("Cleaned JSON:", cleanJSON); // Debug log
      
      // Try to parse the JSON
      parsed = JSON.parse(cleanJSON);
      
      // Validate and fix required fields
      if (!parsed.summary) parsed.summary = "Analysis completed successfully";
      if (!Array.isArray(parsed.keyFeatures)) parsed.keyFeatures = [];
      if (!Array.isArray(parsed.strengths)) parsed.strengths = [];
      if (!Array.isArray(parsed.weaknesses)) parsed.weaknesses = [];
      
      console.log("Successfully parsed JSON:", Object.keys(parsed));
      
    } catch (err) {
      console.log("JSON parse failed:", err.message);
      console.log("Attempting to extract partial data...");
      
      // Try to extract partial information from the text
      const summaryMatch = aiText.match(/"summary":\s*"([^"]+)"/);
      const businessMatch = aiText.match(/"businessModel":\s*"([^"]+)"/);
      
      parsed = {
        summary: summaryMatch ? summaryMatch[1] : aiText.substring(0, 300) + (aiText.length > 300 ? "..." : ""),
        businessModel: businessMatch ? businessMatch[1] : "Business model analysis not available",
        keyFeatures: ["Feature analysis not available"],
        targetAudience: "Target audience analysis not available",
        strengths: ["Strength analysis not available"],
        weaknesses: ["Weakness analysis not available"],
        seoScore: "Fair",
        uiUxScore: "Fair",
        overallRating: "Fair"
      };
      
      console.log("Using fallback parsing");
    }

    const saved = await Website.create({
      url: site.url,
      title: site.title,
      description: site.description,
      predictedType: site.predictedType,
      aiAnalysis: parsed
    });

    return { site, parsed, id: saved._id };
  }
}

/* =========================
   ROUTES
========================= */

app.post("/analyze", async (req, res) => {
  try {
    const { url } = req.body;

    const result = await AIEngine.analyzeWebsite(url);

    const analysisData = {
      greeting: `✅ Analysis completed for ${result.site.title}`,
      url: result.site.url,
      title: result.site.title,
      description: result.site.description,
      predictedType: result.site.predictedType,
      ...result.parsed
    };

    res.json({
      success: true,
      analysis: analysisData
    });

  } catch (error) {
    console.error("ANALYZE ERROR FULL:", error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

app.post("/chat", async (req, res) => {
  try {
    const { message } = req.body;
    if (!message) return res.status(400).json({ error: "Message required" });

    const prompt = `
You are a smart and friendly AI assistant.
Give clear answer. No repetition.

User question:
${message}
`;

    const aiText = await AIEngine.callAIStable(prompt);

    res.json({
      success: true,
      response: aiText
    });

  } catch (err) {
    console.log("CHAT ERROR:", err.message);
    res.status(500).json({ error: "Chat failed" });
  }
});

/* =========================
   START SERVER
========================= */

app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});