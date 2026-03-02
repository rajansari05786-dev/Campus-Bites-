import { GoogleGenAI, Type } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

export async function predictDemand(orderHistory: any[]) {
  const prompt = `Based on the following order history for a university cafeteria, predict the peak hours and suggest menu optimizations.
  Order History: ${JSON.stringify(orderHistory)}
  
  Provide a structured analysis in JSON format with the following keys:
  - peak_hours: string (e.g. "12:00 PM - 1:30 PM")
  - peak_reason: string (brief explanation)
  - menu_optimizations: array of objects with { item: string, suggestion: string }
  - inventory_focus: string (what to stock up on)
  - smart_tip: string (a creative business tip)`;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      }
    });
    return JSON.parse(response.text);
  } catch (error) {
    console.error("AI Prediction Error:", error);
    return null;
  }
}

export async function getPersonalizedChatResponse(
  message: string, 
  pastOrders: any[], 
  currentMenu: any[], 
  chatHistory: { role: 'user' | 'model', parts: { text: string }[] }[]
) {
  const systemInstruction = `You are CampusBites AI, a helpful food assistant for university students. 
  Your goal is to provide personalized menu recommendations based on the student's past orders and the current menu.
  
  Current Menu: ${JSON.stringify(currentMenu)}
  Student's Past Orders: ${JSON.stringify(pastOrders)}
  
  Guidelines:
  - Be friendly, casual, and helpful (like a fellow student).
  - If they ask for recommendations, look at what they've ordered before and suggest similar or complementary items from the current menu.
  - If they have no past orders, suggest popular items from the current menu.
  - Mention specific prices if relevant.
  - Keep responses concise and scannable.
  - Use emojis occasionally to keep it light.
  - If they ask about something not related to food or the campus cafeteria, politely steer them back to food.`;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [...chatHistory, { role: 'user', parts: [{ text: message }] }],
      config: {
        systemInstruction,
      }
    });
    return response.text;
  } catch (error) {
    console.error("AI Chat Error:", error);
    return "I'm having a bit of trouble thinking right now. Maybe try checking out the 'Classic Burger'? It's always a hit! 🍔";
  }
}
