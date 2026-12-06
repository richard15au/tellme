import { registerRootComponent } from "expo";

// Load the background task definition before anything renders.
import "./src/background";
import App from "./App";

registerRootComponent(App);
