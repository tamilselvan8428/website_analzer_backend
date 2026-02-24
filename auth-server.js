import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import axios from "axios";
import puppeteer from "puppeteer";
import cheerio from "cheerio";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import nodemailer from "nodemailer";
import { OAuth2Client } from "google-auth-library";

const app = express();
app.use(cors());
app.use(express.json());

// Configuration
const PORT = process.env.PORT || 5000;
const AI_API_KEY = process.env.AI_API_KEY;
const MODEL = "gemini-2.5-flash";
const AI_API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const JWT_SECRET = process.env.JWT_SECRET || "your-secret-key";
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;

// Database
mongoose.connect(process.env.MONGO_URL)
  .then(() => console.log("✅ MongoDB Connected"))
  .catch(err => console.log("❌ Mongo Error:", err.message));

mongoose.set("strictQuery", false);

// Schemas
const UserSchema = new mongoose.Schema({
  name: String,
  email: { type: String, unique: true },
  password: String,
  googleId: String,
  isEmailVerified: { type: Boolean, default: false },
  otp: String,
  otpExpires: Date,
  analyses: [{
    url: String,
    title: String,
    analysis: Object,
    createdAt: { type: Date, default: Date.now }
  }],
  favoriteSites: [{
    url: String,
    title: String,
    addedAt: { type: Date, default: Date.now }
  }]
});

const WebsiteSchema = new mongoose.Schema({
  url: String,
  title: String,
  description: String,
  predictedType: String,
  aiAnalysis: Object,
  createdAt: { type: Date, default: Date.now }
});

const User = mongoose.model("User", UserSchema);
const Website = mongoose.model("Website", WebsiteSchema);

// Email Transporter
const transporter = nodemailer.createTransporter({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});

// Google OAuth Client
const googleClient = new OAuth2Client(GOOGLE_CLIENT_ID);

// Middleware
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ success: false, message: "Access token required" });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ success: false, message: "Invalid token" });
    }
    req.user = user;
    next();
  });
};

// Helper Functions
const generateOTP = () => {
  return Math.floor(100000 + Math.random() * 900000).toString();
};

const sendOTP = async (email, otp) => {
  const mailOptions = {
    from: process.env.EMAIL_USER,
    to: email,
    subject: 'Your OTP for Website Analyzer',
    html: `
      <div style="max-width: 600px; margin: 0 auto; padding: 20px; font-family: Arial, sans-serif;">
        <h2 style="color: #333;">🔐 OTP Verification</h2>
        <p>Your One-Time Password (OTP) for Website Analyzer is:</p>
        <div style="background: #f0f0f0; padding: 20px; text-align: center; border-radius: 8px; margin: 20px 0;">
          <span style="font-size: 32px; font-weight: bold; color: #667eea;">${otp}</span>
        </div>
        <p>This OTP will expire in 10 minutes.</p>
        <p style="color: #666; font-size: 14px;">If you didn't request this OTP, please ignore this email.</p>
      </div>
    `
  };

  await transporter.sendMail(mailOptions);
};

// AI Engine
class AIEngine {
  static async callAI(prompt, temperature = 0.6, timeout = 10000) {
    try {
      const response = await axios.post(
        `${AI_API_URL}?key=${AI_API_KEY}`,
        {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: temperature,
            maxOutputTokens: 2048
          }
        },
        { timeout }
      );

      return response.data.candidates?.[0]?.content?.parts?.[0]?.text || "";
    } catch (err) {
      console.log("AI ERROR:", err.message);
      return "AI Error occurred.";
    }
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
      
      if (this.isCompleteJSON(fullResponse)) {
        console.log("JSON appears complete, breaking");
        break;
      }
      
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
    
    const cleanText = text.replace(/```json/g, '').replace(/```/g, '').trim();
    
    if (!cleanText.startsWith('{') || !cleanText.endsWith('}')) {
      return false;
    }
    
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
      args: ["--no-sandbox"]
    });

    const page = await browser.newPage();
    await page.goto(url, {
      waitUntil: "networkidle2",
      timeout: 30000
    });

    const html = await page.content();
    await browser.close();

    const $ = cheerio.load(html);
    const title = $('title').text() || "No title found";
    const description = $('meta[name="description"]').attr('content') || "No description found";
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

    console.log("Raw AI Response:", aiText);

    let parsed;

    try {
      let cleanText = aiText
        .replace(/```json/g, '')
        .replace(/```/g, '')
        .trim();
      
      const jsonMatch = cleanText.match(/\{[\s\S]*\}/);
      let cleanJSON = jsonMatch ? jsonMatch[0] : cleanText;
      
      console.log("Cleaned JSON:", cleanJSON);
      
      parsed = JSON.parse(cleanJSON);
      
      if (!parsed.summary) parsed.summary = "Analysis completed successfully";
      if (!Array.isArray(parsed.keyFeatures)) parsed.keyFeatures = [];
      if (!Array.isArray(parsed.strengths)) parsed.strengths = [];
      if (!Array.isArray(parsed.weaknesses)) parsed.weaknesses = [];
      
      console.log("Successfully parsed JSON:", Object.keys(parsed));
      
    } catch (err) {
      console.log("JSON parse failed:", err.message);
      console.log("Attempting to extract partial data...");
      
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

// Authentication Routes
app.post('/auth/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.json({ success: false, message: "User already exists" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const otp = generateOTP();
    const otpExpires = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    const user = new User({
      name,
      email,
      password: hashedPassword,
      otp,
      otpExpires
    });

    await user.save();
    await sendOTP(email, otp);

    res.json({ 
      success: true, 
      message: "Registration successful! Please check your email for OTP." 
    });
  } catch (error) {
    console.error("Registration error:", error);
    res.status(500).json({ success: false, message: "Registration failed" });
  }
});

app.post('/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ email });
    if (!user) {
      return res.json({ success: false, message: "User not found" });
    }

    const isValidPassword = await bcrypt.compare(password, user.password);
    if (!isValidPassword) {
      return res.json({ success: false, message: "Invalid password" });
    }

    if (!user.isEmailVerified) {
      const otp = generateOTP();
      const otpExpires = new Date(Date.now() + 10 * 60 * 1000);

      user.otp = otp;
      user.otpExpires = otpExpires;
      await user.save();

      await sendOTP(email, otp);

      return res.json({ 
        success: true, 
        requiresOTP: true,
        message: "Please check your email for OTP verification." 
      });
    }

    const token = jwt.sign({ userId: user._id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });

    res.json({ 
      success: true, 
      token,
      user: { name: user.name, email: user.email }
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ success: false, message: "Login failed" });
  }
});

app.post('/auth/verify-otp', async (req, res) => {
  try {
    const { email, otp } = req.body;

    const user = await User.findOne({ email });
    if (!user) {
      return res.json({ success: false, message: "User not found" });
    }

    if (user.otp !== otp || user.otpExpires < new Date()) {
      return res.json({ success: false, message: "Invalid or expired OTP" });
    }

    user.isEmailVerified = true;
    user.otp = null;
    user.otpExpires = null;
    await user.save();

    const token = jwt.sign({ userId: user._id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });

    res.json({ 
      success: true, 
      token,
      user: { name: user.name, email: user.email }
    });
  } catch (error) {
    console.error("OTP verification error:", error);
    res.status(500).json({ success: false, message: "OTP verification failed" });
  }
});

app.post('/auth/resend-otp', async (req, res) => {
  try {
    const { email } = req.body;

    const user = await User.findOne({ email });
    if (!user) {
      return res.json({ success: false, message: "User not found" });
    }

    const otp = generateOTP();
    const otpExpires = new Date(Date.now() + 10 * 60 * 1000);

    user.otp = otp;
    user.otpExpires = otpExpires;
    await user.save();

    await sendOTP(email, otp);

    res.json({ success: true, message: "OTP sent successfully!" });
  } catch (error) {
    console.error("Resend OTP error:", error);
    res.status(500).json({ success: false, message: "Failed to resend OTP" });
  }
});

app.get('/auth/google', (req, res) => {
  const redirectUri = `http://localhost:5000/auth/google/callback`;
  const scope = 'profile email';
  
  const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?` +
    `client_id=${GOOGLE_CLIENT_ID}&` +
    `redirect_uri=${encodeURIComponent(redirectUri)}&` +
    `response_type=code&` +
    `scope=${encodeURIComponent(scope)}`;
  
  res.redirect(authUrl);
});

app.get('/auth/google/callback', async (req, res) => {
  try {
    const { code } = req.query;
    
    const tokenResponse = await axios.post('https://oauth2.googleapis.com/token', {
      client_id: GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      code,
      grant_type: 'authorization_code',
      redirect_uri: `http://localhost:5000/auth/google/callback`
    });

    const { id_token } = tokenResponse.data;
    const ticket = await googleClient.verifyIdToken({
      idToken: id_token,
      audience: GOOGLE_CLIENT_ID
    });

    const payload = ticket.getPayload();
    const { email, name, sub: googleId } = payload;

    let user = await User.findOne({ email });
    
    if (!user) {
      user = new User({
        name,
        email,
        googleId,
        isEmailVerified: true
      });
      await user.save();
    } else if (!user.googleId) {
      user.googleId = googleId;
      user.isEmailVerified = true;
      await user.save();
    }

    const token = jwt.sign({ userId: user._id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });

    res.redirect(`http://localhost:3000/dashboard?token=${token}`);
  } catch (error) {
    console.error("Google OAuth error:", error);
    res.redirect('http://localhost:3000/login?error=auth_failed');
  }
});

// Protected Routes
app.get('/user/profile', authenticateToken, async (req, res) => {
  try {
    const user = await User.findById(req.user.userId);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const stats = {
      totalAnalyses: user.analyses.length,
      recentAnalyses: user.analyses.slice(-5).reverse().map(analysis => ({
        title: analysis.title,
        url: analysis.url,
        date: analysis.createdAt.toLocaleDateString(),
        rating: analysis.analysis?.overallRating || 'Fair'
      })),
      favoriteSites: user.favoriteSites
    };

    res.json({
      success: true,
      user: { name: user.name, email: user.email },
      stats
    });
  } catch (error) {
    console.error("Profile error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch profile" });
  }
});

// Website Analysis Routes (Updated with user tracking)
app.post("/analyze", authenticateToken, async (req, res) => {
  try {
    const { url } = req.body;
    const userId = req.user.userId;

    const result = await AIEngine.analyzeWebsite(url);

    const analysisData = {
      greeting: `✅ Analysis completed for ${result.site.title}`,
      url: result.site.url,
      title: result.site.title,
      description: result.site.description,
      predictedType: result.site.predictedType,
      ...result.parsed
    };

    // Save to user's analysis history
    await User.findByIdAndUpdate(userId, {
      $push: {
        analyses: {
          url: result.site.url,
          title: result.site.title,
          analysis: analysisData,
          createdAt: new Date()
        }
      }
    });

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

// Start Server
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📋 Available endpoints:`);
  console.log(`  POST /auth/register - User registration`);
  console.log(`  POST /auth/login - User login`);
  console.log(`  POST /auth/verify-otp - OTP verification`);
  console.log(`  POST /auth/resend-otp - Resend OTP`);
  console.log(`  GET /auth/google - Google OAuth`);
  console.log(`  GET /auth/google/callback - Google OAuth callback`);
  console.log(`  GET /user/profile - User profile (protected)`);
  console.log(`  POST /analyze - Website analysis (protected)`);
  console.log(`  POST /chat - General chat`);
});
