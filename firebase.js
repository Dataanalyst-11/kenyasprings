// Replace these values with your Firebase project's Web App configuration.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// For Firebase JS SDK v7.20.0 and later, measurementId is optional
export const firebaseConfig = {
  apiKey: "AIzaSyAWB7RdkvI6sRvRCgqgZYVJ5Q_eMXtLqAM",
  authDomain: "kenya-springs-production.firebaseapp.com",
  projectId: "kenya-springs-production",
  storageBucket: "kenya-springs-production.firebasestorage.app",
  messagingSenderId: "583427444442",
  appId: "1:583427444442:web:91cc938bfaf0562787dfe3",
  measurementId: "G-T3R8KPSBE5"
};
export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
