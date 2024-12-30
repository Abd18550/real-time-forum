document.addEventListener("DOMContentLoaded", () => {
    const signInForm = document.getElementById("signin-form");
    const signUpForm = document.getElementById("signup-form");
    const signUpLink = document.getElementById("switch-to-signup");
    const signInLink = document.getElementById("switch-to-signin");
    const createPostForm = document.getElementById("createPostForm");

    // Toggle between Sign-In and Sign-Up forms
    if (signUpLink && signInLink) {
        signUpLink.addEventListener("click", (e) => {
            e.preventDefault();
            signInForm.classList.add("hidden");
            signUpForm.classList.remove("hidden");
        });

        signInLink.addEventListener("click", (e) => {
            e.preventDefault();
            signUpForm.classList.add("hidden");
            signInForm.classList.remove("hidden");
        });
    }

    // Handle Sign-Up Form Submission
    if (signUpForm) {
        signUpForm.addEventListener("submit", async (e) => {
            e.preventDefault();

            const formData = new FormData(signUpForm);

            // Validate fields (optional)
            if (!formData.get("nickname") || !formData.get("email") || !formData.get("password")) {
                displayMessage("Please fill in all required fields", "error");
                return;
            }

            const payload = Object.fromEntries(formData.entries());

            // Convert `age` from string to integer
            if (payload.age) {
                payload.age = parseInt(payload.age, 10);

                // Validate age
                if (isNaN(payload.age) || payload.age <= 0) {
                    displayMessage("Please enter a valid age.", "error");
                    return;
                }
            }

            try {
                const response = await fetch("/signup", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify(payload),
                });

                const result = await response.json();

                if (result.status === "success") {
                    displayMessage("Sign-Up successful! Redirecting...", "success");
                    setTimeout(() => location.reload(), 1500);
                } else {
                    displayMessage(result.message, "error");
                }
            } catch (error) {
                console.error("Sign-Up Error:", error);
                displayMessage("An error occurred during Sign-Up.", "error");
            }
        });
    }

    // Handle Sign-In Form Submission
    if (signInForm) {
        signInForm.addEventListener("submit", async (e) => {
            e.preventDefault();

            const formData = new FormData(signInForm);

            // Validate fields
            if (!formData.get("identifier") || !formData.get("password")) {
                displayMessage("Please fill in both fields", "error");
                return;
            }

            const payload = Object.fromEntries(formData.entries());

            try {
                const response = await fetch("/signin", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify(payload),
                });

                const result = await response.json();

                if (result.status === "success") {
                    displayMessage("Login successful! Redirecting...", "success");
                    setTimeout(() => location.reload(), 1500);
                } else {
                    displayMessage(result.message, "error");
                }
            } catch (error) {
                console.error("Sign-In Error:", error);
                displayMessage("An error occurred during Sign-In.", "error");
            }
        });
    }

    // Handle Create Post Form Submission
    if (createPostForm) {
        createPostForm.addEventListener("submit", async (e) => {
            e.preventDefault();

            const formData = new FormData(createPostForm);

            if (!formData.get("content")) {
                displayMessage("Please write something to post!", "error");
                return;
            }

            const payload = Object.fromEntries(formData.entries());

            try {
                const response = await fetch("/create-post", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify(payload),
                });

                const result = await response.json();

                if (result.status === "success") {
                    displayMessage("Post created successfully!", "success");
                    setTimeout(() => location.reload(), 1500);
                } else {
                    displayMessage(result.message, "error");
                }
            } catch (error) {
                console.error("Create Post Error:", error);
                displayMessage("An error occurred while creating the post.", "error");
            }
        });
    }

    // Utility function to display messages dynamically
    function displayMessage(message, type) {
        const messageBox = document.createElement("div");
        messageBox.textContent = message;
        messageBox.className = `message ${type}`; // Use classes for styling: success or error
        document.body.appendChild(messageBox);

        setTimeout(() => {
            messageBox.remove();
        }, 3000); // Remove the message after 3 seconds
    }
});
