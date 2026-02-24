import puppeteer from "puppeteer";
import axios from "axios";

const AI_API_KEY = process.env.AI_API_KEY;

class AIEngine {

  static async analyzeAndCompare(url) {
    const browser = await puppeteer.launch({
      headless: "new",
      args: ["--no-sandbox"]
    });

    const page = await browser.newPage();
    await page.goto(url, { waitUntil: "domcontentloaded" });

    const content = await page.evaluate(() =>
      document.body.innerText.slice(0, 3000)
    );

    await browser.close();

    const response = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent?key=${AI_API_KEY}`,
      {
        contents: [
          {
            parts: [
              {
                text: `Analyze this website:\n\n${content}`
              }
            ]
          }
        ]
      }
    );

    const aiText =
      response.data.candidates?.[0]?.content?.parts?.[0]?.text || "No AI output";

    return {
      mainSite: url,
      similarSite: "Competitor Example",
      suggestions: aiText
    };
  }
}

export default AIEngine;