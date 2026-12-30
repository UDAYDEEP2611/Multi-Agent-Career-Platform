// Where to learn common skills: official tutorials, well-known free courses
// and the certifications employers ask for. The Skill Gap Plan starts here,
// then adds what the web research finds (Microsoft Learn, GitHub). Hours
// are rough guides for someone who already programs. Skills that aren't
// listed get search links instead of made-up courses.

const course = (title, url, provider, hours, free = true) => ({ title, url, provider, hours, free });
const cert = (title, url, provider, hours) => ({ title, url, provider, hours, free: false });

const LF = "Linux Foundation";
const MS = "Microsoft";

const CATALOG = [
  { names: ["python"], courses: [course("The Python Tutorial", "https://docs.python.org/3/tutorial/", "Python.org", 10), course("Scientific Computing with Python", "https://www.freecodecamp.org/learn/scientific-computing-with-python/", "freeCodeCamp", 30)], certs: [cert("PCEP: Certified Entry-Level Python Programmer", "https://pythoninstitute.org/pcep", "Python Institute", 20)] },
  { names: ["sql"], courses: [course("Intro to SQL", "https://www.kaggle.com/learn/intro-to-sql", "Kaggle Learn", 3), course("Relational Database", "https://www.freecodecamp.org/learn/relational-database/", "freeCodeCamp", 25)], certs: [] },
  { names: ["postgresql", "postgres"], courses: [course("PostgreSQL Tutorial", "https://www.postgresql.org/docs/current/tutorial.html", "PostgreSQL.org", 6)], certs: [] },
  { names: ["mongodb"], courses: [course("MongoDB University", "https://learn.mongodb.com/", "MongoDB", 12)], certs: [cert("MongoDB Associate Developer", "https://learn.mongodb.com/pages/certification-program", "MongoDB", 20)] },
  { names: ["redis"], courses: [course("Redis University", "https://university.redis.io/", "Redis", 8)], certs: [] },
  { names: ["javascript"], courses: [course("JavaScript: learn web development", "https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Scripting", "MDN", 20)], certs: [] },
  { names: ["typescript"], courses: [course("The TypeScript Handbook", "https://www.typescriptlang.org/docs/handbook/intro.html", "TypeScript", 8)], certs: [] },
  { names: ["react", "react.js"], courses: [course("Learn React", "https://react.dev/learn", "React", 12)], certs: [] },
  { names: ["next.js", "nextjs"], courses: [course("Learn Next.js", "https://nextjs.org/learn", "Vercel", 10)], certs: [] },
  { names: ["angular"], courses: [course("Angular tutorials", "https://angular.dev/tutorials", "Angular", 10)], certs: [] },
  { names: ["vue", "vue.js"], courses: [course("Vue tutorial", "https://vuejs.org/tutorial/", "Vue", 6)], certs: [] },
  { names: ["node.js", "nodejs", "node"], courses: [course("Learn Node.js", "https://nodejs.org/en/learn/getting-started/introduction-to-nodejs", "Node.js", 10)], certs: [] },
  { names: ["graphql"], courses: [course("Learn GraphQL", "https://graphql.org/learn/", "GraphQL Foundation", 5)], certs: [] },
  { names: ["fastapi"], courses: [course("FastAPI tutorial", "https://fastapi.tiangolo.com/tutorial/", "FastAPI", 6)], certs: [] },
  { names: ["django"], courses: [course("Writing your first Django app", "https://docs.djangoproject.com/en/stable/intro/tutorial01/", "Django", 6)], certs: [] },
  { names: ["flask"], courses: [course("Flask tutorial", "https://flask.palletsprojects.com/en/stable/tutorial/", "Pallets", 5)], certs: [] },
  { names: ["java"], courses: [course("Learn Java", "https://dev.java/learn/", "Oracle", 25)], certs: [] },
  { names: ["go", "golang"], courses: [course("A Tour of Go", "https://go.dev/tour/", "Go", 8)], certs: [] },
  { names: ["rust"], courses: [course("The Rust Programming Language", "https://doc.rust-lang.org/book/", "Rust", 30)], certs: [] },
  { names: ["git", "github", "version control"], courses: [course("Pro Git", "https://git-scm.com/book/en/v2", "git-scm.com", 8)], certs: [] },
  { names: ["github actions", "ci/cd", "continuous integration"], courses: [course("GitHub Actions documentation", "https://docs.github.com/en/actions", "GitHub", 6)], certs: [cert("GitHub Actions certification", "https://resources.github.com/learn/certifications/", "GitHub", 15)] },
  { names: ["linux", "unix"], courses: [course("Introduction to Linux (LFS101)", "https://training.linuxfoundation.org/training/introduction-to-linux/", LF, 14)], certs: [cert("Linux Foundation Certified System Administrator (LFCS)", "https://training.linuxfoundation.org/certification/linux-foundation-certified-sysadmin-lfcs/", LF, 40)] },
  { names: ["docker", "containers"], courses: [course("Docker: get started", "https://docs.docker.com/get-started/", "Docker", 6)], certs: [] },
  { names: ["kubernetes", "k8s"], courses: [course("Kubernetes basics", "https://kubernetes.io/docs/tutorials/kubernetes-basics/", "Kubernetes", 4), course("Introduction to Kubernetes (LFS158)", "https://training.linuxfoundation.org/training/introduction-to-kubernetes/", LF, 14)], certs: [cert("Certified Kubernetes Application Developer (CKAD)", "https://training.linuxfoundation.org/certification/certified-kubernetes-application-developer-ckad/", LF, 40), cert("Certified Kubernetes Administrator (CKA)", "https://training.linuxfoundation.org/certification/certified-kubernetes-administrator-cka/", LF, 50)] },
  { names: ["terraform", "infrastructure as code"], courses: [course("Terraform tutorials", "https://developer.hashicorp.com/terraform/tutorials", "HashiCorp", 10)], certs: [cert("HashiCorp Certified: Terraform Associate", "https://developer.hashicorp.com/certifications/infrastructure-automation", "HashiCorp", 20)] },
  { names: ["ansible"], courses: [course("Getting started with Ansible", "https://docs.ansible.com/ansible/latest/getting_started/index.html", "Red Hat", 6)], certs: [] },
  { names: ["aws", "amazon web services"], courses: [course("AWS Skill Builder", "https://skillbuilder.aws/", "AWS", 15)], certs: [cert("AWS Certified Cloud Practitioner", "https://aws.amazon.com/certification/certified-cloud-practitioner/", "AWS", 20), cert("AWS Certified Solutions Architect – Associate", "https://aws.amazon.com/certification/certified-solutions-architect-associate/", "AWS", 60)] },
  { names: ["azure", "microsoft azure"], courses: [], certs: [cert("Microsoft Certified: Azure Fundamentals (AZ-900)", "https://learn.microsoft.com/en-us/credentials/certifications/azure-fundamentals/", MS, 15)] },
  { names: ["gcp", "google cloud", "google cloud platform"], courses: [course("Google Cloud training", "https://cloud.google.com/learn/training", "Google Cloud", 15)], certs: [cert("Google Cloud Associate Cloud Engineer", "https://cloud.google.com/learn/certification/cloud-engineer", "Google Cloud", 50)] },
  { names: ["kafka", "apache kafka", "event streaming"], courses: [course("Kafka quickstart", "https://kafka.apache.org/quickstart", "Apache Kafka", 2), course("Confluent Developer courses", "https://developer.confluent.io/courses/", "Confluent", 12)], certs: [cert("Confluent Certified Developer for Apache Kafka", "https://www.confluent.io/certification/", "Confluent", 30)] },
  { names: ["spark", "apache spark", "pyspark"], courses: [course("Spark quick start", "https://spark.apache.org/docs/latest/quick-start.html", "Apache Spark", 3), course("Databricks Academy", "https://www.databricks.com/learn/training/home", "Databricks", 12)], certs: [cert("Databricks Certified Associate Developer for Apache Spark", "https://www.databricks.com/learn/certification/apache-spark-developer-associate", "Databricks", 30)] },
  { names: ["databricks"], courses: [course("Databricks Academy", "https://www.databricks.com/learn/training/home", "Databricks", 12)], certs: [cert("Databricks Certified Data Engineer Associate", "https://www.databricks.com/learn/certification/data-engineer-associate", "Databricks", 30)] },
  { names: ["airflow", "apache airflow"], courses: [course("Airflow fundamentals tutorial", "https://airflow.apache.org/docs/apache-airflow/stable/tutorial/fundamentals.html", "Apache Airflow", 4)], certs: [cert("Astronomer Certification for Apache Airflow", "https://www.astronomer.io/certification/", "Astronomer", 20)] },
  { names: ["snowflake"], courses: [course("Snowflake learning", "https://learn.snowflake.com/", "Snowflake", 10)], certs: [cert("SnowPro Core Certification", "https://www.snowflake.com/en/resources/learn/certifications/", "Snowflake", 30)] },
  { names: ["dbt"], courses: [course("dbt Learn", "https://learn.getdbt.com/", "dbt Labs", 8)], certs: [cert("dbt Analytics Engineering Certification", "https://www.getdbt.com/certifications/analytics-engineer-certification-exam", "dbt Labs", 25)] },
  { names: ["power bi"], courses: [], certs: [cert("Microsoft Certified: Power BI Data Analyst Associate (PL-300)", "https://learn.microsoft.com/en-us/credentials/certifications/data-analyst-associate/", MS, 40)] },
  { names: ["tableau"], courses: [course("Tableau free training", "https://www.tableau.com/learn/training", "Tableau", 8)], certs: [cert("Tableau certification", "https://www.tableau.com/learn/certification", "Tableau", 30)] },
  { names: ["pandas"], courses: [course("Pandas", "https://www.kaggle.com/learn/pandas", "Kaggle Learn", 4)], certs: [] },
  { names: ["data visualization"], courses: [course("Data Visualization", "https://www.kaggle.com/learn/data-visualization", "Kaggle Learn", 4)], certs: [] },
  { names: ["statistics", "probability"], courses: [course("Statistics and probability", "https://www.khanacademy.org/math/statistics-probability", "Khan Academy", 30)], certs: [] },
  { names: ["machine learning"], courses: [course("Machine Learning Crash Course", "https://developers.google.com/machine-learning/crash-course", "Google", 15), course("Intro to Machine Learning", "https://www.kaggle.com/learn/intro-to-machine-learning", "Kaggle Learn", 3)], certs: [] },
  { names: ["deep learning"], courses: [course("Practical Deep Learning for Coders", "https://course.fast.ai/", "fast.ai", 40)], certs: [] },
  { names: ["pytorch"], courses: [course("PyTorch tutorials", "https://pytorch.org/tutorials/", "PyTorch", 12)], certs: [] },
  { names: ["tensorflow", "keras"], courses: [course("TensorFlow tutorials", "https://www.tensorflow.org/tutorials", "TensorFlow", 12)], certs: [] },
  { names: ["computer vision"], courses: [course("Computer Vision", "https://www.kaggle.com/learn/computer-vision", "Kaggle Learn", 4)], certs: [] },
  { names: ["nlp", "natural language processing", "hugging face", "transformers"], courses: [course("Hugging Face LLM Course", "https://huggingface.co/learn/llm-course", "Hugging Face", 20)], certs: [] },
  { names: ["llms", "large language models", "generative ai", "genai", "prompt engineering", "rag", "retrieval-augmented generation"], courses: [course("Hugging Face LLM Course", "https://huggingface.co/learn/llm-course", "Hugging Face", 20), course("DeepLearning.AI short courses", "https://www.deeplearning.ai/short-courses/", "DeepLearning.AI", 6)], certs: [] },
  { names: ["langchain", "langgraph"], courses: [course("LangChain Academy", "https://academy.langchain.com/", "LangChain", 8)], certs: [] },
  { names: ["mlflow", "mlops"], courses: [course("Made With ML", "https://madewithml.com/", "Made With ML", 25)], certs: [] },
  { names: ["system design", "distributed systems"], courses: [course("The System Design Primer", "https://github.com/donnemartin/system-design-primer", "GitHub", 20)], certs: [] },
  { names: ["data structures", "algorithms"], courses: [course("Coding Interview University", "https://github.com/jwasham/coding-interview-university", "GitHub", 60)], certs: [] },
  { names: ["elasticsearch"], courses: [course("Elastic free training", "https://www.elastic.co/training/free", "Elastic", 8)], certs: [] },
  { names: ["jenkins"], courses: [course("Jenkins tutorials", "https://www.jenkins.io/doc/tutorials/", "Jenkins", 5)], certs: [] },
  { names: ["security", "cybersecurity", "information security"], courses: [], certs: [cert("CompTIA Security+", "https://www.comptia.org/certifications/security", "CompTIA", 60)] },
  { names: ["scrum", "agile"], courses: [course("The Scrum Guide", "https://scrumguides.org/", "Scrum.org", 2)], certs: [cert("Professional Scrum Master I (PSM I)", "https://www.scrum.org/assessments/professional-scrum-master-i-certification", "Scrum.org", 15)] },
  { names: ["project management"], courses: [], certs: [cert("Project Management Professional (PMP)", "https://www.pmi.org/certifications/project-management-pmp", "PMI", 80)] }
];

const keyOf = (name) => String(name || "").toLowerCase().replace(/\s+/g, " ").trim();
const BY_NAME = new Map(CATALOG.flatMap((entry) => entry.names.map((name) => [name, entry])));

// { courses, certs } for a skill, or null
function catalogFor(skill) {
  const key = keyOf(skill);
  return BY_NAME.get(key) || BY_NAME.get(key.replace(/^apache /, "")) || BY_NAME.get(key.replace(/\.js$/, "")) || BY_NAME.get(key.replace(/\s*\(.*\)$/, "")) || null;
}

// Search pages for any skill: honest links, not invented courses
const searchLinks = (skill) => [
  course(`Courses on Coursera: ${skill}`, `https://www.coursera.org/search?query=${encodeURIComponent(skill)}`, "Coursera search", 12, false),
  course(`Full courses on YouTube: ${skill}`, `https://www.youtube.com/results?search_query=${encodeURIComponent(`${skill} full course`)}`, "YouTube search", 6)
];

module.exports = { catalogFor, searchLinks, CATALOG };
