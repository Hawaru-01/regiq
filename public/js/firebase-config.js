import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

export const firebaseConfig = {
  apiKey: "AIzaSyCCbdsJbxxQDs5B3YopaWtg_VmM4p-LQh8",
  authDomain: "regiq-mpc-queue.firebaseapp.com",
  projectId: "regiq-mpc-queue",
  storageBucket: "regiq-mpc-queue.firebasestorage.app",
  messagingSenderId: "962930611642",
  appId: "1:962930611642:web:f858795d14afffc85af983"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
