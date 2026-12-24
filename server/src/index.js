import express from "express";

const app = express();
const PORT = process.env.PORT || 3000;



app.get("/",(req,res)=>{
  res.send("Krikbuzz Live: server chal raha hai")
})

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});


app.use((req, res) => {
  res.status(404).json({ error: "Route not found" });
});

app.listen(PORT, () => {
  console.log(`Server chal raha hai port ${PORT} pe`);
});